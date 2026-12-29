//! Sends notifications through the push services of Apple, Google, Mozilla and
//! Microsoft, which wake a phone while the app is closed.
//!
//! The text is encrypted for one browser (RFC 8291), so the services can't read
//! it, and signed (RFC 8292), so only this server can send to that browser.

use std::time::Duration;

use aes_gcm::{Aes128Gcm, KeyInit, aead::Aead};
use base64::{
    Engine,
    alphabet::URL_SAFE,
    engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig},
};
use chrono::{DateTime, Utc};
use hkdf::Hkdf;
use p256::{
    PublicKey, SecretKey,
    ecdsa::{Signature, SigningKey, signature::Signer},
    elliptic_curve::{Generate, sec1::ToSec1Point},
};
use reqwest::{Client, StatusCode, Url, header, redirect};
use serde::Deserialize;
use serde_json::json;
use sha2::Sha256;
use thiserror::Error;

use crate::domain::alerts::Alert;

/// The only places this server will send to. Without this list, anyone could
/// make it call any address. `*` stands for one or more names.
pub const PUSH_SERVICES: [&str; 5] = [
    "https://web.push.apple.com",
    "https://fcm.googleapis.com",
    "https://updates.push.services.mozilla.com",
    "https://*.push.apple.com",
    "https://*.notify.windows.com",
];

/// Tells the push services whose server this is.
const CONTACT: &str = "https://whereismybus-app.vercel.app";
const LONGEST_ENDPOINT: usize = 1024;
/// News about a bus is misleading when it is old, so a phone that was off for
/// longer than this never gets it.
const KEEP_SECONDS: u32 = 180;
/// The services refuse signatures that last longer than a day.
const SIGNATURE_LASTS: chrono::Duration = chrono::Duration::hours(12);

/// Browsers leave out the padding, but it is allowed.
const BASE64: GeneralPurpose = GeneralPurpose::new(
    &URL_SAFE,
    GeneralPurposeConfig::new()
        .with_encode_padding(false)
        .with_decode_padding_mode(DecodePaddingMode::Indifferent),
);

#[derive(Debug, Error)]
pub enum PushError {
    #[error("the notification could not be encrypted")]
    Encryption,
    #[error("the browser no longer accepts notifications")]
    Gone,
    #[error("the push service answered with status {0}")]
    Status(StatusCode),
    #[error("the push service did not answer: {0}")]
    Http(reqwest::Error),
}

impl From<reqwest::Error> for PushError {
    /// The address identifies someone's phone, so it must not reach the logs.
    fn from(error: reqwest::Error) -> Self {
        Self::Http(error.without_url())
    }
}

/// What a browser hands out so that it can be reached.
#[derive(Deserialize)]
pub struct RawSubscription {
    endpoint: String,
    keys: RawKeys,
}

#[derive(Deserialize)]
struct RawKeys {
    p256dh: String,
    auth: String,
}

/// A checked subscription. It has no `Debug`, so it can't be logged by mistake.
#[derive(Clone, PartialEq, Eq)]
pub struct Subscription {
    endpoint: Url,
    public_key: PublicKey,
    secret: [u8; 16],
}

pub struct Push {
    http: Client,
    services: Vec<String>,
    key: SigningKey,
}

impl Push {
    /// Makes a new signing key. Subscriptions belong to a key, but reminders are
    /// lost in a restart just the same, so there is no secret to look after. The
    /// app subscribes again when it sees another key.
    pub fn new<'a>(services: impl IntoIterator<Item = &'a str>) -> Result<Self, reqwest::Error> {
        Ok(Self {
            http: Client::builder()
                .user_agent("transit-tracker/0.1")
                .timeout(Duration::from_secs(10))
                .redirect(redirect::Policy::none())
                .build()?,
            services: services.into_iter().map(str::to_owned).collect(),
            key: SigningKey::generate(),
        })
    }

    /// Browsers need this to subscribe.
    pub fn public_key(&self) -> String {
        BASE64.encode(self.key.verifying_key().to_sec1_point(false))
    }

    pub fn accept(&self, raw: &RawSubscription) -> Option<Subscription> {
        if raw.endpoint.len() > LONGEST_ENDPOINT {
            return None;
        }
        let endpoint: Url = raw.endpoint.parse().ok()?;
        let is_known = endpoint.username().is_empty()
            && endpoint.password().is_none()
            && self
                .services
                .iter()
                .any(|service| matches_origin(service, &endpoint));
        if !is_known {
            return None;
        }
        Some(Subscription {
            endpoint,
            public_key: PublicKey::from_sec1_bytes(&BASE64.decode(&raw.keys.p256dh).ok()?).ok()?,
            secret: BASE64.decode(&raw.keys.auth).ok()?.try_into().ok()?,
        })
    }

    /// `id` lets a newer alert replace an older one about the same trip.
    pub async fn send(
        &self,
        to: &Subscription,
        id: &str,
        alert: &Alert,
        now: DateTime<Utc>,
    ) -> Result<(), PushError> {
        let text = json!({ "id": id, "title": alert.title, "body": alert.body }).to_string();
        let salt = <[u8; 16]>::generate();
        let body = encrypt(text.as_bytes(), to, &SecretKey::generate(), salt)
            .ok_or(PushError::Encryption)?;
        let response = self
            .http
            .post(to.endpoint.clone())
            .header(header::AUTHORIZATION, self.signature(&to.endpoint, now))
            .header(header::CONTENT_ENCODING, "aes128gcm")
            .header(header::CONTENT_TYPE, "application/octet-stream")
            .header("TTL", KEEP_SECONDS)
            .header("Urgency", "high")
            .body(body)
            .send()
            .await?;
        match response.status() {
            status if status.is_success() => Ok(()),
            StatusCode::NOT_FOUND | StatusCode::GONE => Err(PushError::Gone),
            status => Err(PushError::Status(status)),
        }
    }

    fn signature(&self, endpoint: &Url, now: DateTime<Utc>) -> String {
        let header = json!({ "typ": "JWT", "alg": "ES256" });
        let claims = json!({
            "aud": endpoint.origin().ascii_serialization(),
            "exp": (now + SIGNATURE_LASTS).timestamp(),
            "sub": CONTACT,
        });
        let signed = format!(
            "{}.{}",
            BASE64.encode(header.to_string()),
            BASE64.encode(claims.to_string())
        );
        let signature: Signature = self.key.sign(signed.as_bytes());
        format!(
            "vapid t={signed}.{}, k={}",
            BASE64.encode(signature.to_bytes()),
            self.public_key()
        )
    }
}

fn matches_origin(service: &str, endpoint: &Url) -> bool {
    match service.split_once("*") {
        Some((scheme, suffix)) => endpoint
            .origin()
            .ascii_serialization()
            .strip_prefix(scheme)
            .and_then(|host| host.strip_suffix(suffix))
            .is_some_and(|name| !name.is_empty()),
        None => endpoint.origin().ascii_serialization() == service,
    }
}

/// One `aes128gcm` record, with the header that RFC 8188 asks for.
fn encrypt(text: &[u8], to: &Subscription, sender: &SecretKey, salt: [u8; 16]) -> Option<Vec<u8>> {
    const RECORD_SIZE: u32 = 4096;
    let receiver_public = to.public_key.to_sec1_point(false);
    let sender_public = sender.public_key().to_sec1_point(false);
    let (receiver_public, sender_public) = (receiver_public.as_bytes(), sender_public.as_bytes());

    let shared = sender.diffie_hellman(&to.public_key);
    let mut secret = [0; 32];
    Hkdf::<Sha256>::new(Some(&to.secret), shared.raw_secret_bytes())
        .expand_multi_info(
            &[b"WebPush: info\0", receiver_public, sender_public],
            &mut secret,
        )
        .ok()?;
    let keys = Hkdf::<Sha256>::new(Some(&salt), &secret);
    let (mut key, mut nonce) = ([0; 16], [0; 12]);
    keys.expand(b"Content-Encoding: aes128gcm\0", &mut key)
        .ok()?;
    keys.expand(b"Content-Encoding: nonce\0", &mut nonce).ok()?;

    // The 2 marks the last record.
    let padded = [text, &[2]].concat();
    let sealed = Aes128Gcm::new(&key.into())
        .encrypt(&nonce.into(), padded.as_slice())
        .ok()?;
    let mut body = salt.to_vec();
    body.extend(RECORD_SIZE.to_be_bytes());
    body.push(u8::try_from(sender_public.len()).ok()?);
    body.extend(sender_public);
    body.extend(sealed);
    Some(body)
}

#[cfg(test)]
mod tests {
    use p256::ecdsa::signature::Verifier;

    use super::*;

    /// The example in RFC 8291, section 5.
    const RECEIVER: &str =
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    const AUTH: &str = "BTBZMqHH6r4Tts7J_aSIgg";

    fn raw(endpoint: &str) -> RawSubscription {
        RawSubscription {
            endpoint: endpoint.to_owned(),
            keys: RawKeys {
                p256dh: RECEIVER.to_owned(),
                auth: AUTH.to_owned(),
            },
        }
    }

    fn push() -> Push {
        Push::new(PUSH_SERVICES).unwrap()
    }

    #[test]
    fn encrypts_like_the_standards_example() {
        let to = push().accept(&raw("https://web.push.apple.com/x")).unwrap();
        let sender = BASE64
            .decode("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")
            .unwrap();
        let salt = BASE64.decode("DGv6ra1nlYgDCS1FRnbzlw").unwrap();
        let body = encrypt(
            b"When I grow up, I want to be a watermelon",
            &to,
            &SecretKey::from_slice(&sender).unwrap(),
            salt.try_into().unwrap(),
        );
        assert_eq!(
            BASE64.encode(body.unwrap()),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg\
             Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBS\
             t2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    #[test]
    fn signs_for_the_push_service_alone() {
        let push = push();
        let now = "2026-12-24T17:00:00Z".parse().unwrap();
        let endpoint = "https://web.push.apple.com/secret-path".parse().unwrap();
        let value = push.signature(&endpoint, now);
        let (token, key) = value
            .strip_prefix("vapid t=")
            .and_then(|rest| rest.split_once(", k="))
            .unwrap();
        assert_eq!(key, push.public_key());
        let (signed, signature) = token.rsplit_once('.').unwrap();
        let signature = Signature::from_slice(&BASE64.decode(signature).unwrap()).unwrap();
        push.key
            .verifying_key()
            .verify(signed.as_bytes(), &signature)
            .unwrap();
        let claims = BASE64.decode(signed.split_once('.').unwrap().1).unwrap();
        let claims: serde_json::Value = serde_json::from_slice(&claims).unwrap();
        assert_eq!(claims["aud"], "https://web.push.apple.com");
        assert_eq!(claims["exp"], 1_798_174_800);
    }

    #[test]
    fn sends_only_to_known_push_services() {
        let push = push();
        for good in [
            "https://web.push.apple.com/QH",
            "https://fcm.googleapis.com/fcm/send/abc",
            "https://wns2-par02p.notify.windows.com/w/?token=x",
        ] {
            assert!(push.accept(&raw(good)).is_some(), "{good}");
        }
        for bad in [
            "http://web.push.apple.com/QH",
            "https://web.push.apple.com:8080/QH",
            "https://user@web.push.apple.com/QH",
            "https://web.push.apple.com.example.com/",
            "https://evilnotify.windows.com/",
            "https://example.com/.notify.windows.com",
            "https://127.0.0.1/",
            "not a url",
        ] {
            assert!(push.accept(&raw(bad)).is_none(), "{bad}");
        }
        let mut bad_key = raw("https://web.push.apple.com/QH");
        bad_key.keys.p256dh = AUTH.to_owned();
        assert!(push.accept(&bad_key).is_none());
    }
}

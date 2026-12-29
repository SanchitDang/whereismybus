//! Asking for alerts and receiving them, with a local server in place of the
//! push services.

use std::sync::{Arc, Mutex};

use axum::{
    Router,
    body::{Body, Bytes, to_bytes},
    http::{HeaderMap, Method, Request, StatusCode, header},
    routing::post,
};
use chrono::{DateTime, Duration, Utc};
use serde_json::{Value, json};
use tower::ServiceExt;
use whereismybus_backend::{
    api::{self, AppState},
    config::Config,
    domain::{live::FreshnessLimits, schedule::Schedule},
    services::{alerts::Alerts, live_feed::LiveFeed, push::Push, schedule_store::ScheduleStore},
};

const LIMITS: FreshnessLimits = FreshnessLimits {
    live: Duration::seconds(90),
    stale: Duration::seconds(300),
};
const FRONTEND: &str = "https://frontend.example";
const ID: &str = "0123456789abcdef0123456789abcdef";

fn at(clock: &str) -> DateTime<Utc> {
    format!("2026-12-24T{clock}-05:00").parse().unwrap()
}

fn before_leaving() -> DateTime<Utc> {
    at("12:00:00")
}

/// Six minutes before the bus, for a walk of five.
fn time_to_leave() -> DateTime<Utc> {
    at("12:04:00")
}

/// Trip t1 goes from A at 12:10 to B at 12:20. A schedule needs both branches,
/// so t2 does the same an hour later.
fn schedule() -> Schedule {
    let trip = |id: &str, branch: &str, start: u32| {
        let call = |stop: &str, sequence: u32| {
            let time = start + sequence * 600;
            json!({ "stop_id": stop, "sequence": sequence, "arrival": time,
                    "departure": time, "can_board": true })
        };
        json!({ "id": id, "service_id": "wk", "headsign": format!("90 W {branch}"),
                "branch": branch, "block_id": null, "shape_id": null,
                "stop_times": [call("A", 0), call("B", 1)] })
    };
    let stop = |id: &str| json!({ "id": id, "name": id, "position": [43.5, -79.75] });
    let data = json!({
        "etag": null,
        "route": { "id": "90", "short_name": "90", "long_name": "Loop" },
        "calendar": { "valid_from": "2026-12-21", "valid_to": "2026-12-31",
                      "services": { "wk": ["2026-12-24"] } },
        "stops": [stop("A"), stop("B")],
        "shapes": {},
        "trips": [trip("t1", "terragar", 43_800), trip("t2", "copenhagen", 47_400)]
    });
    Schedule::new(serde_json::from_value(data).unwrap()).unwrap()
}

type Received = Arc<Mutex<Vec<(HeaderMap, Bytes)>>>;

struct App {
    router: Router,
    state: AppState,
    received: Received,
    push_url: String,
}

impl App {
    /// `answer` is what the push service says to every notification.
    async fn new(answer: StatusCode) -> Self {
        let received = Received::default();
        let list = Arc::clone(&received);
        let service = Router::new().route(
            "/phone",
            post(async move |headers: HeaderMap, body: Bytes| {
                list.lock().unwrap().push((headers, body));
                answer
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });

        let config = Config {
            port: 0,
            allowed_origins: vec![FRONTEND.parse().unwrap()],
            freshness: LIMITS,
        };
        let nowhere = "http://127.0.0.1:1/";
        let state = AppState {
            schedules: Arc::new(ScheduleStore::new(schedule())),
            live: Arc::new(LiveFeed::new(nowhere, nowhere).unwrap()),
            alerts: Arc::new(Alerts::new(Push::new([base.as_str()]).unwrap())),
            freshness: LIMITS,
            now: before_leaving,
        };
        Self {
            router: api::router(&config, state.clone()),
            state,
            received,
            push_url: format!("{base}/phone"),
        }
    }

    fn reminder(&self) -> Value {
        json!({
            "subscription": { "endpoint": self.push_url, "keys": {
                // The example in RFC 8291.
                "p256dh": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
                "auth": "BTBZMqHH6r4Tts7J_aSIgg" } },
            "purpose": "reminder",
            "rides": [{ "tripId": "t1", "board": "A", "alight": "B" }],
            "departure": "2026-12-24T12:10:00-05:00",
            "walkMinutes": 5,
            "onBoard": false
        })
    }

    async fn send(&self, method: Method, id: &str, body: &Value) -> (StatusCode, Value) {
        let request = Request::builder()
            .method(method)
            .uri(format!("/api/v1/alerts/{id}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let response = self.router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), 1 << 20).await.unwrap();
        (status, serde_json::from_slice(&bytes).unwrap_or_default())
    }

    async fn check(&self, now: fn() -> DateTime<Utc>) -> usize {
        let AppState {
            schedules, live, ..
        } = &self.state;
        self.state.alerts.check(schedules, live, LIMITS, now).await;
        self.received.lock().unwrap().len()
    }
}

#[tokio::test]
async fn sends_a_reminder_when_it_is_time_to_leave() {
    let app = App::new(StatusCode::CREATED).await;
    let (status, _) = app.send(Method::PUT, ID, &app.reminder()).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(app.check(before_leaving).await, 0);
    // The app repeats its request now and then.
    app.send(Method::PUT, ID, &app.reminder()).await;
    assert_eq!(app.check(time_to_leave).await, 1);
    assert_eq!(app.check(time_to_leave).await, 1);

    let received = app.received.lock().unwrap();
    let (headers, body) = &received[0];
    assert_eq!(headers["content-encoding"], "aes128gcm");
    assert_eq!(headers["ttl"], "180");
    let signature = headers["authorization"].to_str().unwrap();
    assert!(signature.ends_with(&app.state.alerts.push.public_key()));
    // The push service can't read it.
    assert!(!String::from_utf8_lossy(body).contains("Leave now"));
}

#[tokio::test]
async fn sends_nothing_after_it_is_cancelled() {
    let app = App::new(StatusCode::CREATED).await;
    app.send(Method::PUT, ID, &app.reminder()).await;
    app.check(before_leaving).await;
    let (status, _) = app.send(Method::DELETE, ID, &Value::Null).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(app.check(time_to_leave).await, 0);
}

#[tokio::test]
async fn forgets_a_phone_that_no_longer_accepts_alerts() {
    let app = App::new(StatusCode::GONE).await;
    app.send(Method::PUT, ID, &app.reminder()).await;
    app.check(before_leaving).await;
    assert_eq!(app.check(time_to_leave).await, 1);
    // Nothing is left to say goodbye to.
    app.state.alerts.say_goodbye(time_to_leave()).await;
    assert_eq!(app.received.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn says_so_when_the_server_stops() {
    let app = App::new(StatusCode::CREATED).await;
    app.send(Method::PUT, ID, &app.reminder()).await;
    app.state.alerts.say_goodbye(before_leaving()).await;
    assert_eq!(app.received.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn rejects_requests_that_make_no_sense() {
    let app = App::new(StatusCode::CREATED).await;
    let changed = |path: &str, value: Value| {
        let mut body = app.reminder();
        *body.pointer_mut(path).unwrap() = value;
        body
    };
    let elsewhere = json!("https://example.com/phone");
    let bad = StatusCode::BAD_REQUEST;
    let unknown = StatusCode::NOT_FOUND;
    for (body, expected) in [
        (json!({}), bad),
        (changed("/subscription/endpoint", elsewhere), bad),
        (changed("/walkMinutes", json!(200)), bad),
        (changed("/rides", json!([])), unknown),
        (changed("/rides/0/tripId", json!("t9")), unknown),
        (changed("/rides/0/board", json!("B")), unknown),
        (
            changed("/departure", json!("2026-12-25T12:10:00-05:00")),
            unknown,
        ),
    ] {
        let (status, answer) = app.send(Method::PUT, ID, &body).await;
        assert_eq!(status, expected, "{body}");
        assert!(answer["error"]["code"].is_string());
    }
    let (status, _) = app.send(Method::PUT, "short", &app.reminder()).await;
    assert_eq!(status, bad);
}

#[tokio::test]
async fn limits_the_alerts_of_one_phone() {
    let app = App::new(StatusCode::CREATED).await;
    for number in 0..10 {
        let id = format!("{number:032x}");
        let (status, _) = app.send(Method::PUT, &id, &app.reminder()).await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }
    let (status, _) = app.send(Method::PUT, ID, &app.reminder()).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn lets_the_website_set_alerts() {
    let app = App::new(StatusCode::CREATED).await;
    let request = Request::builder()
        .method(Method::OPTIONS)
        .uri(format!("/api/v1/alerts/{ID}"))
        .header(header::ORIGIN, FRONTEND)
        .header(header::ACCESS_CONTROL_REQUEST_METHOD, "PUT")
        .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "content-type")
        .body(Body::empty())
        .unwrap();
    let response = app.router.clone().oneshot(request).await.unwrap();
    let allowed = |name| response.headers()[name].to_str().unwrap().to_lowercase();
    assert!(allowed("access-control-allow-methods").contains("put"));
    assert!(allowed("access-control-allow-headers").contains("content-type"));
}

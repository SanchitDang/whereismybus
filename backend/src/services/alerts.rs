//! Follows the buses that people asked to be told about.
//!
//! Everything is kept in memory only. A restart loses it, so people are told
//! when the server stops, and the app sends its list again when it is opened.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use chrono::{DateTime, Utc};
use tokio::{
    sync::Notify,
    task::JoinSet,
    time::{sleep, timeout},
};

use super::{
    live_feed::LiveFeed,
    push::{Push, PushError, Subscription},
    schedule_store::ScheduleStore,
};
use crate::domain::{
    alerts::{Alert, Plan, Watch},
    eta::Estimator,
    live::FreshnessLimits,
};

/// As often as MiWay publishes.
const INTERVAL: Duration = Duration::from_secs(15);
const RETRY_AFTER: Duration = Duration::from_secs(2);
/// Hosts stop a server that takes much longer than this to finish.
const LONGEST_GOODBYE: Duration = Duration::from_secs(8);

/// Protects a small server's memory.
const MOST_WATCHES: usize = 1000;
const MOST_PER_PHONE: usize = 10;

struct Entry {
    subscription: Subscription,
    watch: Watch,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Full;

pub struct Alerts {
    pub push: Push,
    entries: Mutex<HashMap<String, Entry>>,
    added: Notify,
}

impl Alerts {
    pub fn new(push: Push) -> Self {
        Self {
            push,
            entries: Mutex::new(HashMap::new()),
            added: Notify::new(),
        }
    }

    /// Adds a plan, or updates the one with this ID.
    pub fn set(&self, id: String, subscription: Subscription, plan: Plan) -> Result<(), Full> {
        let mut entries = self.lock();
        if let Some(entry) = entries.get_mut(&id) {
            entry.subscription = subscription;
            entry.watch.update(plan);
            return Ok(());
        }
        let from_this_phone = entries
            .values()
            .filter(|entry| entry.subscription == subscription)
            .count();
        if entries.len() >= MOST_WATCHES || from_this_phone >= MOST_PER_PHONE {
            return Err(Full);
        }
        let watch = Watch::new(plan);
        entries.insert(
            id,
            Entry {
                subscription,
                watch,
            },
        );
        self.added.notify_one();
        Ok(())
    }

    pub fn remove(&self, id: &str) {
        self.lock().remove(id);
    }

    /// Runs for as long as the server does. It asks MiWay for nothing while
    /// nobody is waiting for a bus.
    pub async fn keep_watch(
        self: Arc<Self>,
        schedules: Arc<ScheduleStore>,
        live: Arc<LiveFeed>,
        limits: FreshnessLimits,
        now: fn() -> DateTime<Utc>,
    ) {
        loop {
            if self.lock().is_empty() {
                self.added.notified().await;
            }
            self.check(&schedules, &live, limits, now).await;
            sleep(INTERVAL).await;
        }
    }

    /// Looks at every bus once, and sends what there is to say.
    pub async fn check(
        self: &Arc<Self>,
        schedules: &ScheduleStore,
        live: &LiveFeed,
        limits: FreshnessLimits,
        now: fn() -> DateTime<Utc>,
    ) {
        let schedule = schedules.current();
        let is_near = |entry: &Entry| entry.watch.is_near(&schedule, now());
        if !self.lock().values().any(is_near) {
            return;
        }
        let snapshot = live.snapshot(&schedule).await;
        let estimator = Estimator {
            schedule: &schedule,
            buses: snapshot.buses().collect(),
            predictions: snapshot.predictions(),
            limits,
            now: now(),
        };
        let mut due = Vec::new();
        self.lock().retain(|id, entry| {
            if !entry.watch.is_near(&schedule, estimator.now) {
                return true;
            }
            let update = entry.watch.check(&estimator);
            for alert in update.alerts {
                due.push((id.clone(), entry.subscription.clone(), alert));
            }
            !update.is_over
        });
        self.send(due, estimator.now).await;
    }

    /// Says that alerts have stopped. Silence would look as if nothing had
    /// changed.
    pub async fn say_goodbye(self: &Arc<Self>, now: DateTime<Utc>) {
        let goodbye = Alert::new(
            "Your bus alerts have stopped",
            "The server restarted. Open the app to turn them back on.",
        );
        let due = self
            .lock()
            .drain()
            .map(|(id, entry)| (id, entry.subscription, goodbye.clone()))
            .collect();
        if timeout(LONGEST_GOODBYE, self.send(due, now)).await.is_err() {
            tracing::warn!("some people were not told that their alerts have stopped");
        }
    }

    /// Sends all at once, so that one slow answer holds up nobody else.
    async fn send(self: &Arc<Self>, due: Vec<(String, Subscription, Alert)>, now: DateTime<Utc>) {
        let mut sending = JoinSet::new();
        for (id, subscription, alert) in due {
            let alerts = Arc::clone(self);
            sending.spawn(async move {
                let send = || alerts.push.send(&subscription, &id, &alert, now);
                let mut result = send().await;
                if matches!(result, Err(PushError::Http(_) | PushError::Status(_))) {
                    sleep(RETRY_AFTER).await;
                    result = send().await;
                }
                match result {
                    Ok(()) => {}
                    Err(PushError::Gone) => alerts.remove(&id),
                    Err(error) => tracing::warn!(%error, "an alert was not delivered"),
                }
            });
        }
        while sending.join_next().await.is_some() {}
    }

    /// A panic elsewhere leaves the list usable, so carry on with it.
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Entry>> {
        self.entries.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

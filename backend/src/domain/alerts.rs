//! What to tell someone about their bus while their phone is locked.
//!
//! A `Watch` is asked again every few seconds and remembers what it has said,
//! so that nobody hears the same thing twice.

use chrono::{DateTime, Duration, NaiveDate, Utc};
use chrono_tz::America::Toronto;

use super::{
    eta::{Estimator, Moment, Outlook},
    ids::{StopId, TripId},
    live::Freshness,
    schedule::{Schedule, Trip, Visit},
};

/// Time to put on shoes. It also covers live data that is half a minute old.
pub const HEAD_START: Duration = Duration::minutes(2);
/// Smaller changes are within the error of the estimates.
const WORTH_TELLING_MINUTES: i64 = 2;
/// Estimates further ahead than this change too often to pass on.
const LATENESS_WINDOW: Duration = Duration::minutes(45);
/// Stops left when it is time to get ready.
const SOON_STOPS: usize = 3;
/// Some stops are 40 seconds apart, and a report can be older than that. So the
/// last alert also goes out one stop early if the bus is this close.
const ALMOST_THERE: Duration = Duration::seconds(60);
/// How long before arriving to speak up when nobody knows where the bus is.
const UNSURE_BEFORE: Duration = Duration::minutes(2);
/// Without live data, a bus is given this long before it counts as gone.
const UNCONFIRMED_LEFT: Duration = Duration::minutes(10);
/// The live feeds are not needed for a bus further away than this.
const NEAR: Duration = Duration::minutes(75);
/// After this long, even a very late trip is over.
const EXPIRES: Duration = Duration::minutes(90);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Leg {
    pub trip_id: TripId,
    pub board: StopId,
    pub alight: StopId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Purpose {
    /// Says when to leave, and is over once the bus has left the stop.
    Reminder,
    /// Also says when to get off.
    Ride,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub purpose: Purpose,
    /// One ride, or two that meet at Meadowvale.
    pub legs: Vec<Leg>,
    pub service_date: NaiveDate,
    /// The walk to the first stop. `None` if they are already there.
    pub walk: Option<Duration>,
    /// Whether they are already on the first bus.
    pub on_board: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Alert {
    pub title: String,
    pub body: String,
}

impl Alert {
    pub fn new(title: impl Into<String>, body: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            body: body.into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Leaving {
    /// Not looked at yet. If the time has come already, the app has shown it.
    New,
    Waiting,
    Told,
}

/// What has been said about one ride.
#[derive(Debug, Clone, Copy, Default)]
struct Told {
    canceled: bool,
    /// The last lateness they know of, in minutes.
    lateness: Option<i64>,
    soon: bool,
    last: bool,
    unsure: bool,
}

#[derive(Debug)]
pub struct Watch {
    plan: Plan,
    leaving: Leaving,
    is_checked: bool,
    told: [Told; 2],
}

/// The alerts due now, and whether there is nothing more to come.
#[derive(Debug, PartialEq, Eq)]
pub struct Update {
    pub alerts: Vec<Alert>,
    pub is_over: bool,
}

/// One ride of a plan, with what is known about each stop.
struct Resolved<'a> {
    trip: &'a Trip,
    board_name: &'a str,
    alight_name: &'a str,
    board: Visit<'a>,
    alight: Visit<'a>,
    outlooks: Vec<Outlook>,
}

impl<'a> Resolved<'a> {
    fn new(estimator: &Estimator<'a>, leg: &Leg, date: NaiveDate) -> Option<Self> {
        let trip = estimator.schedule.trip(&leg.trip_id)?;
        let (board, alight) = stops_of(trip, leg)?;
        let name = |id| Some(estimator.schedule.stop(id)?.name.as_str());
        Some(Self {
            trip,
            board_name: name(&leg.board)?,
            alight_name: name(&leg.alight)?,
            board: Visit::new(trip, date, board)?,
            alight: Visit::new(trip, date, alight)?,
            outlooks: estimator.trip_outlooks(trip, date),
        })
    }

    fn at(&self, visit: &Visit<'_>) -> Outlook {
        self.outlooks
            .get(visit.index)
            .copied()
            .unwrap_or(Outlook::ScheduleOnly)
    }

    fn departure(&self) -> DateTime<Utc> {
        self.board.departure().to_utc()
    }

    /// Whether the bus has left the stop to get on at, as far as we know.
    fn has_left(&self, now: DateTime<Utc>, grace: Duration) -> bool {
        match self.at(&self.board) {
            Outlook::Passed => true,
            Outlook::ScheduleOnly => now >= self.departure() + grace,
            Outlook::Estimated(_) | Outlook::Canceled => false,
        }
    }

    fn is_running(&self, estimator: &Estimator<'_>) -> bool {
        estimator
            .bus_on(self.trip, self.board.service_date)
            .is_some_and(|bus| {
                estimator
                    .limits
                    .check(bus.report.reported_at, estimator.now)
                    == Freshness::Live
            })
    }

    /// Stops still to come, up to and including the one to get off at. `None`
    /// if nobody knows where the bus is.
    fn stops_left(&self, estimator: &Estimator<'_>) -> Option<usize> {
        let is_known = self.is_running(estimator)
            && self
                .outlooks
                .iter()
                .any(|outlook| *outlook != Outlook::ScheduleOnly);
        is_known.then(|| {
            self.outlooks[..=self.alight.index]
                .iter()
                .filter(|outlook| !matches!(outlook, Outlook::Passed | Outlook::Canceled))
                .count()
        })
    }

    /// "90E", as the front of the bus has it.
    fn bus(&self) -> String {
        let mut words = self.trip.headsign.split_whitespace();
        match (words.next(), words.next()) {
            (Some(number), Some(way @ ("N" | "E" | "S" | "W"))) => format!("{number}{way}"),
            (Some(number), _) => number.to_owned(),
            _ => "bus".to_owned(),
        }
    }
}

/// Where a ride begins and ends in its trip's list of stops.
fn stops_of(trip: &Trip, leg: &Leg) -> Option<(usize, usize)> {
    let calls = &trip.stop_times;
    let board = calls.iter().position(|call| call.stop_id == leg.board)?;
    let ride = calls
        .iter()
        .skip(board + 1)
        .position(|call| call.stop_id == leg.alight)?;
    Some((board, board + 1 + ride))
}

impl Plan {
    /// Whether the schedule has these trips on that date, in this order.
    pub fn is_valid(&self, schedule: &Schedule) -> bool {
        (1..=2).contains(&self.legs.len())
            && self.legs.iter().all(|leg| {
                schedule.trip(&leg.trip_id).is_some_and(|trip| {
                    stops_of(trip, leg).is_some()
                        && schedule
                            .data()
                            .calendar
                            .runs_on(&trip.service_id, self.service_date)
                })
            })
    }

    /// When the first bus is scheduled to leave its first stop.
    pub fn departure(&self, schedule: &Schedule) -> Option<DateTime<Utc>> {
        let leg = self.legs.first()?;
        let trip = schedule.trip(&leg.trip_id)?;
        let (board, _) = stops_of(trip, leg)?;
        Some(
            Visit::new(trip, self.service_date, board)?
                .departure()
                .to_utc(),
        )
    }

    /// Only ever true when the schedule confirms that one bus runs both trips.
    fn stays_on_board(&self, schedule: &Schedule) -> bool {
        match self.legs.as_slice() {
            [first, second] => schedule
                .trip(&first.trip_id)
                .and_then(|trip| schedule.stay_onboard_for(trip, self.service_date))
                .is_some_and(|next| next.id == second.trip_id),
            _ => false,
        }
    }
}

impl Watch {
    pub fn new(plan: Plan) -> Self {
        Self {
            plan,
            leaving: Leaving::New,
            is_checked: false,
            told: [Told::default(); 2],
        }
    }

    /// Takes a newer version of the same plan, and remembers what was said.
    pub fn update(&mut self, plan: Plan) {
        if plan.legs != self.plan.legs || plan.service_date != self.plan.service_date {
            *self = Self::new(plan);
            return;
        }
        if plan.walk != self.plan.walk {
            self.leaving = Leaving::New;
        }
        self.plan = plan;
    }

    /// Whether the bus is close enough for live data to matter.
    pub fn is_near(&self, schedule: &Schedule, now: DateTime<Utc>) -> bool {
        self.plan
            .departure(schedule)
            .is_none_or(|departure| departure - now <= NEAR)
    }

    pub fn check(&mut self, estimator: &Estimator<'_>) -> Update {
        let now = estimator.now;
        let legs: Option<Vec<_>> = self
            .plan
            .legs
            .iter()
            .map(|leg| Resolved::new(estimator, leg, self.plan.service_date))
            .collect();
        let Some(legs) = legs else {
            // MiWay has replaced the schedule since this was set.
            return Update {
                alerts: vec![Alert::new(
                    "Your alerts have stopped",
                    "MiWay changed the schedule. Open the app to find your bus again.",
                )],
                is_over: true,
            };
        };
        let (Some(first), Some(last)) = (legs.first(), legs.last()) else {
            return Update {
                alerts: Vec::new(),
                is_over: true,
            };
        };
        if self.is_over(first, last, now) {
            return Update {
                alerts: Vec::new(),
                is_over: true,
            };
        }

        let stays = self.plan.stays_on_board(estimator.schedule);
        // The bus takes up its next trip only when the first one is over.
        let first_is_over = legs.len() > 1
            && (first.at(&first.alight) == Outlook::Passed
                || (first.at(&first.alight) == Outlook::ScheduleOnly
                    && now >= first.alight.arrival())
                || (stays && last.is_running(estimator) && !first.is_running(estimator)));
        let index = usize::from(first_is_over);
        let current = if first_is_over { last } else { first };
        let is_riding = if index == 0 {
            self.plan.on_board || current.has_left(now, Duration::zero())
        } else {
            stays || current.has_left(now, Duration::zero())
        };

        let mut alerts = Vec::new();
        for (number, leg) in legs.iter().enumerate().skip(index) {
            let told = &mut self.told[number];
            if leg.at(&leg.board) == Outlook::Canceled && !told.canceled {
                told.canceled = true;
                alerts.push(Alert::new(
                    format!("The {} {} is cancelled", clock(leg.departure()), leg.bus()),
                    "Open the app to find the next one.",
                ));
            }
        }
        if !is_riding {
            alerts.extend(self.before_boarding(current, index, now));
        } else if self.plan.purpose == Purpose::Ride {
            // Staying onboard, so the stop that matters is on the next trip.
            let (target, stops_after) = if stays && index == 0 {
                (last, last.alight.index - last.board.index)
            } else {
                (current, 0)
            };
            // One count runs through both trips, so it is remembered in one place.
            let index = if stays { 1 } else { index };
            let stops_left = current
                .stops_left(estimator)
                .map(|stops| stops + stops_after);
            let changes = legs.len() > 1 && index == 0;
            alerts.extend(self.on_board(estimator, target, index, stops_left, changes));
        }
        self.is_checked = true;
        Update {
            alerts,
            is_over: false,
        }
    }

    fn is_over(&self, first: &Resolved<'_>, last: &Resolved<'_>, now: DateTime<Utc>) -> bool {
        match self.plan.purpose {
            Purpose::Reminder => {
                first.has_left(now, UNCONFIRMED_LEFT) || now >= first.departure() + EXPIRES
            }
            Purpose::Ride => {
                last.at(&last.alight) == Outlook::Passed
                    || now >= last.alight.arrival().to_utc() + EXPIRES
            }
        }
    }

    fn before_boarding(
        &mut self,
        leg: &Resolved<'_>,
        index: usize,
        now: DateTime<Utc>,
    ) -> Option<Alert> {
        let outlook = leg.at(&leg.board);
        if outlook == Outlook::Canceled {
            return None;
        }
        let scheduled = leg.departure();
        let expected = outlook.expected(scheduled);
        let lateness =
            matches!(outlook, Outlook::Estimated(_)).then(|| minute(expected) - minute(scheduled));
        let stop = leg.board_name;
        let told = &mut self.told[index];

        if let Some(walk) = self.plan.walk.filter(|_| index == 0) {
            let is_time = now >= expected - walk - HEAD_START;
            match self.leaving {
                Leaving::New if is_time => self.leaving = Leaving::Told,
                Leaving::New => self.leaving = Leaving::Waiting,
                Leaving::Waiting if is_time => {
                    self.leaving = Leaving::Told;
                    told.lateness = lateness.or(told.lateness);
                    let timing = match lateness {
                        None => "by the schedule, with no live time".to_owned(),
                        Some(0) => "on time".to_owned(),
                        Some(minutes) => describe(minutes),
                    };
                    return Some(Alert::new(
                        format!("Leave now for the {}", leg.bus()),
                        format!(
                            "Walk about {} min to {stop}. The bus is due at {}, {timing}.",
                            walk.num_minutes(),
                            clock(expected),
                        ),
                    ));
                }
                Leaving::Waiting | Leaving::Told => {}
            }
        }

        let lateness = lateness.filter(|_| expected - now <= LATENESS_WINDOW)?;
        // The app was showing the time when this was set.
        let known = match told.lateness {
            Some(known) => known,
            None if self.is_checked => 0,
            None => lateness,
        };
        if (lateness - known).abs() < WORTH_TELLING_MINUTES {
            told.lateness = Some(known);
            return None;
        }
        told.lateness = Some(lateness);
        let title = match lateness {
            0 => format!("The {} is back on time", leg.bus()),
            minutes => format!("The {} is {}", leg.bus(), describe(minutes)),
        };
        Some(Alert::new(
            title,
            format!(
                "Now due at {stop} at {}. Scheduled {}.",
                clock(expected),
                clock(scheduled)
            ),
        ))
    }

    fn on_board(
        &mut self,
        estimator: &Estimator<'_>,
        target: &Resolved<'_>,
        index: usize,
        stops_left: Option<usize>,
        changes: bool,
    ) -> Option<Alert> {
        let now = estimator.now;
        let outlook = estimator.outlook(&target.alight, Moment::Arrival);
        if matches!(outlook, Outlook::Passed | Outlook::Canceled) {
            return None;
        }
        let arrives = outlook.expected(target.alight.arrival().to_utc());
        let name = target.alight_name;
        let action = if changes { "Change buses" } else { "Get off" };
        let told = &mut self.told[index];

        let Some(stops) = stops_left else {
            if told.last || told.unsure || arrives - now > UNSURE_BEFORE {
                return None;
            }
            told.unsure = true;
            return Some(Alert::new(
                "Your stop may be close",
                format!(
                    "No live position right now. {action} at {name}, expected at {}.",
                    clock(arrives)
                ),
            ));
        };
        let is_last = stops <= 1 || (stops == 2 && arrives - now <= ALMOST_THERE);
        if is_last && !told.last {
            (told.soon, told.last) = (true, true);
            let title = if stops <= 1 {
                format!("{action} at the next stop")
            } else {
                format!("{action} in {stops} stops")
            };
            return Some(Alert::new(
                title,
                format!("{name}, at about {}.", clock(arrives)),
            ));
        }
        if stops <= SOON_STOPS && !told.soon {
            told.soon = true;
            return Some(Alert::new(
                format!("{stops} stops left"),
                format!("{action} at {name}, at about {}.", clock(arrives)),
            ));
        }
        None
    }
}

/// Compares the minutes as shown, so a difference always adds up.
fn minute(time: DateTime<Utc>) -> i64 {
    time.timestamp().div_euclid(60)
}

fn describe(lateness: i64) -> String {
    if lateness < 0 {
        format!("{} min early", -lateness)
    } else {
        format!("{lateness} min late")
    }
}

fn clock(time: DateTime<Utc>) -> String {
    time.with_timezone(&Toronto).format("%-I:%M %p").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{
        live::{Bus, Motion, StopPrediction, TripPrediction, TripRef, VehicleReport},
        test_route::{LIMITS, at, report, schedule},
    };

    fn leg(trip: &str, board: &str, alight: &str) -> Leg {
        Leg {
            trip_id: trip.into(),
            board: board.into(),
            alight: alight.into(),
        }
    }

    fn plan(purpose: Purpose, legs: Vec<Leg>) -> Plan {
        Plan {
            purpose,
            legs,
            service_date: "2026-12-24".parse().unwrap(),
            walk: Some(Duration::minutes(5)),
            on_board: false,
        }
    }

    /// From B at 12:10 to D at 12:30, on trip t1.
    fn simple(purpose: Purpose) -> Watch {
        Watch::new(plan(purpose, vec![leg("t1", "B", "D")]))
    }

    /// Trip t1 predicted to run this many minutes late.
    fn late(clock: &str, minutes: i64) -> TripPrediction {
        let stop = |id: &str, scheduled| {
            let time = Some(at(scheduled) + Duration::minutes(minutes));
            StopPrediction {
                sequence: None,
                stop_id: Some(id.into()),
                arrival: time,
                departure: time,
                skipped: false,
            }
        };
        TripPrediction {
            trip: TripRef {
                trip_id: "t1".into(),
                service_date: Some("2026-12-24".parse().unwrap()),
            },
            canceled: false,
            updated_at: Some(at(clock)),
            stops: vec![
                stop("B", "12:10:00"),
                stop("C", "12:20:00"),
                stop("D", "12:30:00"),
            ],
        }
    }

    /// Checks at one moment, with a bus this far along its trip. Stops are
    /// 1,112 m apart.
    fn check_with(
        watch: &mut Watch,
        clock: &str,
        bus: Option<(&str, f64)>,
        predictions: &[TripPrediction],
    ) -> Update {
        let schedule = schedule();
        let report: Option<(VehicleReport, f64)> =
            bus.map(|(trip, progress)| (report(trip, clock, 43.6), progress));
        let buses = report.iter().map(|(report, progress)| Bus {
            report,
            motion: Motion::Unknown,
            progress: Some(*progress),
        });
        watch.check(&Estimator {
            schedule: &schedule,
            buses: buses.collect(),
            predictions,
            limits: LIMITS,
            now: at(clock),
        })
    }

    fn check(watch: &mut Watch, clock: &str, bus: Option<(&str, f64)>) -> Vec<String> {
        titles(check_with(watch, clock, bus, &[]))
    }

    fn titles(update: Update) -> Vec<String> {
        update.alerts.into_iter().map(|alert| alert.title).collect()
    }

    const NOTHING: [&str; 0] = [];

    #[test]
    fn says_once_when_to_leave() {
        // Due at 12:10, so with a 5 minute walk and 2 to spare, that is 12:03.
        let mut watch = simple(Purpose::Reminder);
        assert_eq!(check(&mut watch, "11:30:00", None), NOTHING);
        assert_eq!(check(&mut watch, "12:02:45", None), NOTHING);
        let update = check_with(&mut watch, "12:03:00", None, &[]);
        assert_eq!(
            update.alerts,
            [Alert::new(
                "Leave now for the terragar",
                "Walk about 5 min to B. The bus is due at 12:10 PM, by the schedule, with no \
                 live time.",
            )]
        );
        assert_eq!(check(&mut watch, "12:03:15", None), NOTHING);
    }

    #[test]
    fn leaves_later_for_a_late_bus() {
        let mut watch = simple(Purpose::Reminder);
        let mut at_time = |clock| titles(check_with(&mut watch, clock, None, &[late(clock, 6)]));
        // Late from the start, which the app was showing.
        assert_eq!(at_time("11:59:00"), NOTHING);
        assert_eq!(at_time("12:03:00"), NOTHING);
        assert_eq!(at_time("12:09:00"), ["Leave now for the terragar"]);
    }

    #[test]
    fn stays_quiet_about_a_time_to_leave_that_had_passed_already() {
        let mut watch = simple(Purpose::Reminder);
        assert_eq!(check(&mut watch, "12:05:00", None), NOTHING);
        assert_eq!(check(&mut watch, "12:05:15", None), NOTHING);
        // A shorter walk makes it worth saying again.
        let mut shorter = watch.plan.clone();
        shorter.walk = Some(Duration::minutes(1));
        watch.update(shorter);
        assert_eq!(check(&mut watch, "12:05:30", None), NOTHING);
        assert_eq!(
            check(&mut watch, "12:07:00", None),
            ["Leave now for the terragar"]
        );
    }

    #[test]
    fn tells_of_changes_worth_knowing() {
        let mut watch = simple(Purpose::Ride);
        watch.plan.walk = None;
        let mut at_time =
            |clock, minutes| titles(check_with(&mut watch, clock, None, &[late(clock, minutes)]));
        assert_eq!(at_time("12:00:00", 0), NOTHING);
        assert_eq!(at_time("12:00:15", 1), NOTHING);
        // Small steps add up.
        assert_eq!(at_time("12:00:30", 2), ["The terragar is 2 min late"]);
        assert_eq!(at_time("12:00:45", 3), NOTHING);
        assert_eq!(at_time("12:01:00", 0), ["The terragar is back on time"]);
        assert_eq!(at_time("12:01:15", -3), ["The terragar is 3 min early"]);
    }

    #[test]
    fn ignores_estimates_for_a_bus_that_is_far_off() {
        let mut watch = simple(Purpose::Ride);
        let far = check_with(&mut watch, "11:20:00", None, &[late("11:20:00", 0)]);
        assert_eq!(titles(far), NOTHING);
        let far = check_with(&mut watch, "11:20:15", None, &[late("11:20:15", 5)]);
        assert_eq!(titles(far), NOTHING);
        let near = check_with(&mut watch, "11:40:00", None, &[late("11:40:00", 5)]);
        assert_eq!(titles(near), ["The terragar is 5 min late"]);
    }

    #[test]
    fn warns_once_of_a_cancelled_bus() {
        let mut watch = simple(Purpose::Reminder);
        let canceled = TripPrediction {
            canceled: true,
            ..late("12:00:00", 0)
        };
        let mut at_time = |clock| {
            titles(check_with(
                &mut watch,
                clock,
                None,
                std::slice::from_ref(&canceled),
            ))
        };
        assert_eq!(at_time("12:00:00"), ["The 12:10 PM terragar is cancelled"]);
        // Nor is it time to leave for it.
        assert_eq!(at_time("12:03:00"), NOTHING);
    }

    #[test]
    fn a_reminder_ends_when_the_bus_has_left() {
        let mut watch = simple(Purpose::Reminder);
        let update = check_with(&mut watch, "12:12:00", Some(("t1", 1300.0)), &[]);
        assert!(update.is_over);
        // Without live data it may only be late.
        assert!(!check_with(&mut watch, "12:15:00", None, &[]).is_over);
        assert!(check_with(&mut watch, "12:20:00", None, &[]).is_over);
    }

    #[test]
    fn counts_down_to_the_last_stop() {
        let mut watch = Watch::new(plan(Purpose::Ride, vec![leg("t1", "A", "D")]));
        assert_eq!(check(&mut watch, "12:00:00", Some(("t1", 0.0))), NOTHING);
        // B, C and D are still to come.
        let update = check_with(&mut watch, "12:02:00", Some(("t1", 200.0)), &[]);
        assert_eq!(update.alerts.len(), 1);
        assert_eq!(update.alerts[0].title, "3 stops left");
        assert!(
            update.alerts[0]
                .body
                .starts_with("Get off at D, at about 12:3")
        );
        assert_eq!(check(&mut watch, "12:12:00", Some(("t1", 1300.0))), NOTHING);
        assert_eq!(
            check(&mut watch, "12:22:00", Some(("t1", 2400.0))),
            ["Get off at the next stop"]
        );
        assert_eq!(check(&mut watch, "12:25:00", Some(("t1", 2800.0))), NOTHING);
    }

    #[test]
    fn speaks_up_early_where_stops_are_close_together() {
        // C and D are still to come, but D is under a minute away.
        let mut watch = simple(Purpose::Ride);
        let clock = "12:29:30";
        let update = check_with(&mut watch, clock, Some(("t1", 2100.0)), &[late(clock, 0)]);
        assert_eq!(titles(update), ["Get off in 2 stops"]);
    }

    #[test]
    fn counts_on_through_meadowvale_when_staying_on_board() {
        let legs = vec![leg("t1", "B", "D"), leg("t2", "A", "Y")];
        let mut watch = Watch::new(plan(Purpose::Ride, legs));
        // C and D, then X and Y.
        assert_eq!(check(&mut watch, "12:12:00", Some(("t1", 1300.0))), NOTHING);
        assert_eq!(
            check(&mut watch, "12:22:00", Some(("t1", 2400.0))),
            ["3 stops left"]
        );
        // The same count, so not said again on the next trip.
        assert_eq!(check(&mut watch, "12:33:00", Some(("t2", 100.0))), NOTHING);
        assert_eq!(
            check(&mut watch, "12:43:00", Some(("t2", 1300.0))),
            ["Get off at the next stop"]
        );
        let update = check_with(&mut watch, "12:54:00", Some(("t2", 2400.0)), &[]);
        assert!(update.is_over);
    }

    #[test]
    fn says_where_to_change_buses() {
        // Another bus runs t4.
        let legs = vec![leg("t1", "C", "D"), leg("t4", "A", "Y")];
        let mut watch = Watch::new(plan(Purpose::Ride, legs));
        assert_eq!(
            check(&mut watch, "12:22:00", Some(("t1", 2400.0))),
            ["Change buses at the next stop"]
        );
        // On the second bus the count starts again.
        assert_eq!(check(&mut watch, "12:40:00", None), NOTHING);
        assert_eq!(
            check(&mut watch, "13:06:00", Some(("t4", 1300.0))),
            ["Get off at the next stop"]
        );
    }

    #[test]
    fn someone_already_on_the_bus_only_hears_when_to_get_off() {
        let mut watch = simple(Purpose::Ride);
        watch.plan.on_board = true;
        // The bus has yet to reach B, then C and D.
        assert_eq!(
            check(&mut watch, "12:06:00", Some(("t1", 600.0))),
            ["3 stops left"]
        );
    }

    #[test]
    fn admits_when_nobody_knows_where_the_bus_is() {
        let mut watch = simple(Purpose::Ride);
        assert_eq!(check(&mut watch, "12:15:00", None), NOTHING);
        assert_eq!(
            check(&mut watch, "12:28:00", None),
            ["Your stop may be close"]
        );
        assert_eq!(check(&mut watch, "12:28:15", None), NOTHING);
        // The bus was late after all.
        assert_eq!(
            check(&mut watch, "12:29:00", Some(("t1", 2400.0))),
            ["Get off at the next stop"]
        );
    }

    #[test]
    fn accepts_only_plans_that_the_schedule_has() {
        let schedule = schedule();
        let is_valid = |legs| plan(Purpose::Ride, legs).is_valid(&schedule);
        assert!(is_valid(vec![leg("t1", "B", "D")]));
        assert!(!is_valid(vec![]));
        assert!(!is_valid(vec![leg("t1", "D", "B")]));
        assert!(!is_valid(vec![leg("t9", "B", "D")]));
        let mut other_day = plan(Purpose::Ride, vec![leg("t1", "B", "D")]);
        other_day.service_date = "2026-12-25".parse().unwrap();
        assert!(!other_day.is_valid(&schedule));
    }
}

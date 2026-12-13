use std::cell::Cell;

use super::host::*;

struct FakeBus {
    owner: Result<bool, String>,
    registered: Result<bool, String>,
    host_queries: Cell<u32>,
}

impl FakeBus {
    fn new(owner: Result<bool, String>, registered: Result<bool, String>) -> Self {
        Self {
            owner,
            registered,
            host_queries: Cell::new(0),
        }
    }
}

impl SniBus for FakeBus {
    fn watcher_has_owner(&self) -> Result<bool, String> {
        self.owner.clone()
    }
    fn host_registered(&self) -> Result<bool, String> {
        self.host_queries.set(self.host_queries.get() + 1);
        self.registered.clone()
    }
}

#[test]
fn owner_and_registered_host_is_available() {
    assert!(host_available(&FakeBus::new(Ok(true), Ok(true))));
}

#[test]
fn watcher_without_a_host_is_not_available() {
    assert!(!host_available(&FakeBus::new(Ok(true), Ok(false))));
}

#[test]
fn no_owner_is_not_available_and_asks_no_further() {
    let bus = FakeBus::new(Ok(false), Ok(true));
    assert!(!host_available(&bus));
    assert_eq!(bus.host_queries.get(), 0);
}

#[test]
fn unreadable_answers_count_as_no_host() {
    assert!(!host_available(&FakeBus::new(
        Err("no bus".into()),
        Ok(true)
    )));
    assert!(!host_available(&FakeBus::new(
        Ok(true),
        Err("denied".into())
    )));
}

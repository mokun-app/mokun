use crate::keep_alive_handover::{ForegroundClaims, Starting};

#[test]
fn a_claimed_target_gets_no_background_twin() {
    let claims = ForegroundClaims::default();
    claims.add("/work/a", "code");
    assert!(claims.covers("/work/a", "code"));
    assert!(!claims.covers("/work/b", "code"));
    assert!(!claims.covers("/data/chat", "chat"));
    claims.remove("/work/a", "code");
    assert!(!claims.covers("/work/a", "code"));
}

#[test]
fn any_claimed_chat_covers_the_chat_space_until_the_last_one_ends() {
    let claims = ForegroundClaims::default();
    claims.add("/data/chat/atlas", "chat");
    claims.add("/data/chat/atlas", "chat");
    claims.remove("/data/chat/atlas", "chat");
    assert!(claims.covers("/data/chat", "chat"));
    claims.remove("/data/chat/atlas", "chat");
    assert!(!claims.covers("/data/chat", "chat"));
}

#[tokio::test]
async fn only_the_start_of_the_same_workspace_is_waited_for() {
    let (starting, installed) = Starting::begin("/work/a", "code");
    assert!(starting.awaited_by("/data/chat", "chat").is_none());
    assert!(starting.awaited_by("/work/b", "code").is_none());

    let awaited = starting.awaited_by("/work/a/", "code").expect("same");
    assert!(awaited.try_lock().is_err(), "still starting");
    drop(installed);
    assert!(awaited.try_lock().is_ok(), "installed");
}

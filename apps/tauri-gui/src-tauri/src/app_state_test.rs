//! The managed-root set must not depend on whether the runtime owner's lock
//! is free: `ensure_runtime` holds it across a spawn.

use std::path::PathBuf;
use std::time::Instant;

use super::grants::{restore_grant, take_grant};
use super::{AppState, GrantPurpose, PathGrant};

#[test]
fn owned_workspace_stays_a_managed_root_while_the_runtime_lock_is_held() {
    let state = AppState::default();
    state.set_owned_workspace(Some(PathBuf::from("/work/atlas")));
    let spawn_in_progress = state.runtime.try_lock().expect("runtime lock is free");

    let roots = state.managed_roots().expect("roots");
    assert!(roots.contains(&PathBuf::from("/work/atlas")));
    drop(spawn_in_progress);

    state.set_owned_workspace(None);
    let roots = state.managed_roots().expect("roots");
    assert!(!roots.contains(&PathBuf::from("/work/atlas")));
}

#[test]
fn granted_folders_are_managed_roots() {
    let state = AppState::default();
    state
        .granted_folders
        .lock()
        .expect("granted folders lock")
        .push(PathBuf::from("/work/picked"));
    assert!(state
        .managed_roots()
        .expect("roots")
        .contains(&PathBuf::from("/work/picked")));
}

fn workspace_grant(state: &AppState, path: &str) -> String {
    let grant_id = "grant-atlas".to_owned();
    state.grants.lock().expect("grants lock").insert(
        grant_id.clone(),
        PathGrant {
            path: PathBuf::from(path),
            purpose: GrantPurpose::Workspace,
            directory: true,
            created_at: Instant::now(),
        },
    );
    grant_id
}

#[test]
fn a_restored_grant_can_be_taken_again_but_a_spent_one_cannot() {
    let state = AppState::default();
    let grant_id = workspace_grant(&state, "/work/atlas");

    let grant = take_grant(&state, &grant_id, GrantPurpose::Workspace, true).expect("first take");
    assert!(take_grant(&state, &grant_id, GrantPurpose::Workspace, true).is_err());

    restore_grant(&state, &grant_id, grant);
    let again = take_grant(&state, &grant_id, GrantPurpose::Workspace, true).expect("retry");
    assert_eq!(again.path, PathBuf::from("/work/atlas"));
    assert!(take_grant(&state, &grant_id, GrantPurpose::Workspace, true).is_err());
}

#[test]
fn a_grant_for_another_purpose_is_refused() {
    let state = AppState::default();
    let grant_id = workspace_grant(&state, "/work/atlas");
    assert!(take_grant(&state, &grant_id, GrantPurpose::WorkingFolder, true).is_err());
}

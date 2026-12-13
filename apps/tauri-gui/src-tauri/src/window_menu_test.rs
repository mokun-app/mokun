use crate::window_menu::{default_item, item_states};

fn enabled(states: [(u32, bool); 6], command: u32) -> bool {
    states
        .iter()
        .find(|(id, _)| *id == command)
        .map(|(_, on)| *on)
        .expect("item")
}

const RESTORE: u32 = 0xF120;
const MOVE: u32 = 0xF010;
const SIZE: u32 = 0xF000;
const MINIMIZE: u32 = 0xF020;
const MAXIMIZE: u32 = 0xF030;
const CLOSE: u32 = 0xF060;

#[test]
fn a_floating_window_cannot_restore() {
    let states = item_states(false, false, true);
    assert!(!enabled(states, RESTORE));
    assert!(enabled(states, MOVE) && enabled(states, SIZE) && enabled(states, MAXIMIZE));
    assert!(enabled(states, MINIMIZE) && enabled(states, CLOSE));
}

#[test]
fn a_maximized_window_restores_but_neither_moves_nor_resizes() {
    let states = item_states(true, false, true);
    assert!(enabled(states, RESTORE));
    assert!(!enabled(states, MOVE) && !enabled(states, SIZE) && !enabled(states, MAXIMIZE));
    assert_eq!(default_item(true, false), RESTORE);
}

#[test]
fn a_minimized_window_only_restores_or_closes() {
    let states = item_states(false, true, true);
    assert!(enabled(states, RESTORE) && enabled(states, CLOSE));
    assert!(!enabled(states, MINIMIZE) && !enabled(states, MOVE) && !enabled(states, SIZE));
}

#[test]
fn a_fixed_size_window_cannot_be_sized_or_maximized() {
    let states = item_states(false, false, false);
    assert!(!enabled(states, SIZE) && !enabled(states, MAXIMIZE));
    assert_eq!(default_item(false, false), CLOSE);
}

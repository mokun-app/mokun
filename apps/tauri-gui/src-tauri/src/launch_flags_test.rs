use crate::launch_flags::launch_flags_from;

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|arg| (*arg).to_owned()).collect()
}

#[test]
fn onboarding_is_off_without_flag_or_env() {
    assert!(!launch_flags_from(args(&["mokun"]), None).onboarding);
}

#[test]
fn onboarding_flag_turns_it_on() {
    assert!(launch_flags_from(args(&["mokun", "--onboarding"]), None).onboarding);
}

#[test]
fn onboarding_env_turns_it_on_unless_it_reads_as_false() {
    assert!(launch_flags_from(args(&["mokun"]), Some("1")).onboarding);
    assert!(!launch_flags_from(args(&["mokun"]), Some("0")).onboarding);
    assert!(!launch_flags_from(args(&["mokun"]), Some("false")).onboarding);
    assert!(!launch_flags_from(args(&["mokun"]), Some("  ")).onboarding);
}

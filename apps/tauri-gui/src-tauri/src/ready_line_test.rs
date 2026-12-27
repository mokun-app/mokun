use super::ready_line::*;
use std::time::{Duration, Instant};

fn valid_line() -> String {
    r#"{"port":5123,"pid":1234,"token":"secret","buildHash":"abc"}"#.to_owned()
}

fn ready(line: ReadyLine) -> RuntimeStartupPayload {
    match line {
        ReadyLine::Ready(payload) => payload,
        ReadyLine::Refused(refusal) => panic!("refused: {refusal:?}"),
    }
}

#[test]
fn parses_the_single_gui_server_line() {
    let payload = ready(parse_ready_line(&valid_line()).expect("valid payload"));
    assert_eq!(
        payload,
        RuntimeStartupPayload {
            port: 5123,
            pid: 1234,
            token: "secret".into(),
            build_hash: "abc".into(),
        }
    );
}

#[test]
fn fails_closed_on_invalid_json_and_missing_fields() {
    assert_eq!(
        parse_ready_line("not json"),
        Err(ReadyLineError::InvalidJson)
    );
    assert_eq!(
        parse_ready_line(r#"{"port":1}"#),
        Err(ReadyLineError::MissingFields)
    );
    assert_eq!(
        parse_ready_line(r#"{"port":99999,"pid":1,"token":"t","buildHash":"b"}"#),
        Err(ReadyLineError::MissingFields)
    );
    assert_eq!(
        parse_ready_line(r#"{"port":0,"pid":1,"token":"t","buildHash":"b"}"#),
        Err(ReadyLineError::MissingFields)
    );
    assert_eq!(
        parse_ready_line(r#"{"port":80,"pid":1,"token":"","buildHash":"b"}"#),
        Err(ReadyLineError::MissingFields)
    );
}

#[test]
fn buffer_handles_fragmented_reads() {
    let mut buffer = ReadyLineBuffer::new();
    let now = Instant::now();
    assert_eq!(
        buffer.push("{\"port\":51", now),
        Ok(None),
        "partial line yields nothing"
    );
    let payload = buffer
        .push("23,\"pid\":1,\"token\":\"t\",\"buildHash\":\"b\"}\n", now)
        .expect("complete line")
        .map(ready)
        .expect("payload present");
    assert_eq!(payload.port, 5123);
}

#[test]
fn buffer_fails_closed_on_overflow_timeout_and_eof() {
    let start = Instant::now();
    let mut overflow = ReadyLineBuffer::with_start(start);
    assert_eq!(
        overflow.push(&"x".repeat(READY_LINE_MAX_BYTES + 1), start),
        Err(ReadyLineError::Overflow)
    );

    let mut timed = ReadyLineBuffer::with_start(start);
    let late = start + READY_LINE_CAP + Duration::from_millis(1);
    assert_eq!(timed.push("{}", late), Err(ReadyLineError::Timeout));

    let eof = ReadyLineBuffer::new();
    assert_eq!(eof.eof_error(), ReadyLineError::Eof);
}

#[test]
fn buffer_ignores_blank_lines_before_the_payload() {
    let mut buffer = ReadyLineBuffer::new();
    let now = Instant::now();
    assert_eq!(buffer.push("\n", now), Ok(None));
    let payload = buffer
        .push(&format!("{}\n", valid_line()), now)
        .expect("ok");
    assert!(payload.is_some());
}

#[test]
fn start_wait_sleeps_to_the_next_slow_start_mark() {
    assert_eq!(start_wait(Duration::ZERO), StartWait::Wait(SLOW_START_MARK));
    assert_eq!(
        start_wait(Duration::from_secs(31)),
        StartWait::Wait(Duration::from_secs(29))
    );
}

#[test]
fn start_wait_keeps_waiting_past_the_old_fixed_timeout() {
    assert!(matches!(
        start_wait(Duration::from_secs(120)),
        StartWait::Wait(_)
    ));
}

#[test]
fn start_wait_never_sleeps_beyond_the_cap_and_then_gives_up() {
    let almost = READY_LINE_CAP - Duration::from_secs(1);
    assert_eq!(start_wait(almost), StartWait::Wait(Duration::from_secs(1)));
    assert_eq!(start_wait(READY_LINE_CAP), StartWait::GiveUp);
    assert_eq!(
        start_wait(READY_LINE_CAP + Duration::from_secs(5)),
        StartWait::GiveUp
    );
}

#[test]
fn reads_a_refused_start_with_the_runtime_that_has_the_folder() {
    let line = r#"{"refused":{"code":"runtime_already_running","incumbent":{"pid":42,"port":5123,"instanceId":"rt-1","lifetime":"clients","buildHash":"abc","protocolVersion":1}}}"#;
    assert_eq!(
        parse_ready_line(line),
        Ok(ReadyLine::Refused(Refusal {
            code: RefusalCode::AlreadyRunning,
            incumbent: Some(Incumbent {
                pid: 42,
                port: 5123,
                instance_id: Some("rt-1".into()),
            }),
        }))
    );
}

#[test]
fn reads_a_refusal_that_names_nobody() {
    for line in [
        r#"{"refused":{"code":"runtime_starting"}}"#,
        r#"{"refused":{"code":"runtime_starting","incumbent":{"pid":42}}}"#,
    ] {
        assert_eq!(
            parse_ready_line(line),
            Ok(ReadyLine::Refused(Refusal {
                code: RefusalCode::Starting,
                incumbent: None,
            }))
        );
    }
}

#[test]
fn an_unknown_refusal_fails_closed() {
    assert_eq!(
        parse_ready_line(r#"{"refused":{"code":"later"}}"#),
        Err(ReadyLineError::MissingFields)
    );
}

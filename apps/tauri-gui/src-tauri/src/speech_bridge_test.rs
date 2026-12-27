use crate::speech_bridge::{
    dictate_url, read_audio_answer, read_dictation_answer, stream_url, talk_audio_url, validate_id,
    validate_pcm, validate_recording, SpeechBridgeFailure, SpeechStreams, MAX_AUDIO_REQUEST_BYTES,
    MAX_DICTATION_BYTES,
};

#[test]
fn urls_name_the_runtime_routes() {
    assert_eq!(
        stream_url(4100, "9b1d-77"),
        "http://127.0.0.1:4100/api/speech/stream/9b1d-77"
    );
    assert_eq!(
        talk_audio_url(4100, "chat-1"),
        "http://127.0.0.1:4100/api/speech/talk/chat-1/audio"
    );
}

#[test]
fn ids_that_could_leave_the_path_are_refused() {
    assert!(validate_id("0b7cbf2e-60f2-4f0f-9c7d-0d9b1b5c0a11").is_ok());
    for bad in ["", "../x", "a/b", "a?b", "a b", "-lead", "a#b"] {
        assert!(validate_id(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn audio_is_whole_samples_within_the_runtime_cap() {
    assert!(validate_pcm(&[0, 0, 1, 0]).is_ok());
    assert!(validate_pcm(&vec![0u8; MAX_AUDIO_REQUEST_BYTES]).is_ok());
    assert!(validate_pcm(&[]).is_err());
    assert!(validate_pcm(&[0, 0, 1]).is_err());
    assert!(validate_pcm(&vec![0u8; MAX_AUDIO_REQUEST_BYTES + 2]).is_err());
}

#[test]
fn an_upload_answer_is_read_from_ok_and_conflict_only() {
    let taken = read_audio_answer(200, br#"{"accepted":true}"#).expect("taken");
    assert!(taken.accepted && taken.reason.is_none());
    let refused =
        read_audio_answer(409, br#"{"accepted":false,"reason":"no talk session"}"#).expect("409");
    assert!(!refused.accepted);
    assert_eq!(refused.reason.as_deref(), Some("no talk session"));
    for status in [403, 404, 413, 500] {
        let failure = read_audio_answer(status, br#"{"error":"nope"}"#).expect_err("status");
        assert!(matches!(failure, SpeechBridgeFailure::Status { status: s, .. } if s == status));
    }
    assert!(read_audio_answer(200, b"not json").is_err());
}

#[test]
fn failures_serialize_with_a_kind_tag() {
    let json = serde_json::to_value(SpeechBridgeFailure::Status {
        status: 409,
        message: "taken".to_owned(),
    })
    .expect("json");
    assert_eq!(json["kind"], "status");
    assert_eq!(json["status"], 409);
    assert_eq!(
        serde_json::to_value(SpeechBridgeFailure::Closed).expect("json")["kind"],
        "closed"
    );
}

#[test]
fn a_cancel_reaches_only_the_registered_reader() {
    let streams = SpeechStreams::default();
    assert!(!streams.cancel("s1"));
    let first = streams.register("s1");
    assert!(streams.cancel("s1"));
    // A reconnect replaces a reader that is still unwinding; the old guard must not
    // remove the new entry when it drops.
    let second = streams.register("s1");
    drop(first);
    assert!(streams.cancel("s1"));
    drop(second);
    assert!(!streams.cancel("s1"));
}

#[test]
fn a_recording_is_whole_samples_within_the_dictation_cap() {
    assert_eq!(
        dictate_url(4100),
        "http://127.0.0.1:4100/api/speech/dictate"
    );
    assert!(validate_recording(&vec![0u8; MAX_DICTATION_BYTES]).is_ok());
    assert!(validate_recording(&vec![0u8; MAX_AUDIO_REQUEST_BYTES * 2]).is_ok());
    assert!(validate_recording(&[]).is_err());
    assert!(validate_recording(&[0, 0, 1]).is_err());
    assert!(validate_recording(&vec![0u8; MAX_DICTATION_BYTES + 2]).is_err());
}

#[test]
fn a_dictation_answer_is_the_text_with_the_language_heard() {
    let heard =
        read_dictation_answer(200, br#"{"text":"Guten Morgen","locale":"de"}"#).expect("200");
    assert_eq!(heard.text, "Guten Morgen");
    assert_eq!(heard.locale.as_deref(), Some("de"));
    let unknown = read_dictation_answer(200, br#"{"text":""}"#).expect("200");
    assert!(unknown.text.is_empty() && unknown.locale.is_none());
    let refused = read_dictation_answer(409, br#"{"error":"terms_required"}"#).expect_err("409");
    assert!(matches!(
        refused,
        SpeechBridgeFailure::Status { status: 409, message } if message.starts_with("terms_required")
    ));
    assert!(read_dictation_answer(200, b"not json").is_err());
    assert!(read_dictation_answer(500, br#"{"error":"transcription_failed"}"#).is_err());
}

#[test]
fn the_upload_caps_are_the_runtimes() {
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/client-transport-limits.json"
    ))
    .expect("contract parses");
    assert_eq!(
        contract["speechAudioRequestMaxBytes"].as_u64(),
        Some(MAX_AUDIO_REQUEST_BYTES as u64)
    );
    assert_eq!(
        contract["speechDictationMaxBytes"].as_u64(),
        Some(MAX_DICTATION_BYTES as u64)
    );
}

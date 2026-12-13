use std::path::Path;

use crate::media_stream::{
    byte_range, media_mime, read_range, stream_url, token_from_path, MediaStreams, MAX_RANGE_BYTES,
    MAX_STAGED_STREAMS,
};

#[test]
fn only_canvas_recordings_have_a_mime() {
    assert_eq!(media_mime(Path::new("/a/Talk.M4A")), Some("audio/mp4"));
    assert_eq!(
        media_mime(Path::new("/a/clip.mov")),
        Some("video/quicktime")
    );
    assert_eq!(media_mime(Path::new("/a/secret.txt")), None);
    assert_eq!(media_mime(Path::new("/a/voice.ogg")), None);
    assert_eq!(media_mime(Path::new("/a/noext")), None);
}

#[test]
fn serves_only_staged_tokens_and_forgets_released_ones() {
    let streams = MediaStreams::default();
    let token = streams.stage("/data/clip.mp4".into()).unwrap();
    assert_eq!(token_from_path(&stream_url(&token)), Some(token.as_str()));
    assert_eq!(
        streams.path(&token).as_deref(),
        Some(Path::new("/data/clip.mp4"))
    );
    // A guessed or malformed token names nothing.
    assert_eq!(streams.path("00000000000000000000000000000000"), None);
    assert_eq!(token_from_path("/..%2Fsecret"), None);
    streams.release(&token);
    assert_eq!(streams.path(&token), None);
    // Bounded: the oldest staged recording is evicted.
    let first = streams.stage("/data/0.mp4".into()).unwrap();
    for index in 1..=MAX_STAGED_STREAMS {
        streams.stage(format!("/data/{index}.mp4").into()).unwrap();
    }
    assert_eq!(streams.path(&first), None);
}

#[test]
fn answers_ranges_capped_and_refuses_unsatisfiable_ones() {
    assert_eq!(byte_range(None, 10), Some((0, 9)));
    assert_eq!(byte_range(Some("bytes=2-5"), 10), Some((2, 5)));
    assert_eq!(byte_range(Some("bytes=4-"), 10), Some((4, 9)));
    assert_eq!(byte_range(Some("bytes=-3"), 10), Some((7, 9)));
    assert_eq!(byte_range(Some("bytes=8-99"), 10), Some((8, 9)));
    assert_eq!(byte_range(Some("bytes=10-"), 10), None);
    assert_eq!(byte_range(Some("bytes=5-2"), 10), None);
    assert_eq!(byte_range(Some("bytes=x-y"), 10), None);
    assert_eq!(byte_range(None, 0), None);
    let big = 100 * MAX_RANGE_BYTES;
    assert_eq!(byte_range(None, big), Some((0, MAX_RANGE_BYTES - 1)));
    assert_eq!(
        byte_range(Some("bytes=5-"), big),
        Some((5, 5 + MAX_RANGE_BYTES - 1))
    );
}

#[test]
fn reads_exactly_the_requested_bytes() {
    let dir = std::env::temp_dir().join(format!("mokun-media-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("clip.mp4");
    std::fs::write(&file, b"0123456789").unwrap();
    assert_eq!(read_range(&file, 2, 5).unwrap(), b"2345");
    let _ = std::fs::remove_dir_all(&dir);
}

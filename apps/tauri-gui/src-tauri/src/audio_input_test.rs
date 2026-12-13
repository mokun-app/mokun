use crate::audio_input::{parse_microphones, record_args, whole_samples, Microphone};

const DUMP: &str = r#"[
  { "id": 31, "type": "PipeWire:Interface:Node",
    "info": { "props": { "media.class": "Audio/Sink", "node.name": "alsa_output.pci-0000_00_1f.3.analog-stereo",
      "node.description": "Built-in Audio Analog Stereo" } } },
  { "id": 61, "type": "PipeWire:Interface:Node",
    "info": { "props": { "media.class": "Audio/Source", "node.name": "alsa_input.usb-Studio_Headset-00.mono-fallback",
      "node.description": "Studio Headset Mono", "node.nick": "Studio Headset" } } },
  { "id": 62, "type": "PipeWire:Interface:Node",
    "info": { "props": { "media.class": "Audio/Source", "node.name": "bluez_input.headset", "node.nick": "Earbuds" } } },
  { "id": 70, "type": "PipeWire:Interface:Client", "info": { "props": { "application.name": "Files" } } },
  { "id": 80, "type": "PipeWire:Interface:Node", "info": null }
]"#;

#[test]
fn only_audio_sources_are_microphones_named_by_description_then_nick() {
    assert_eq!(
        parse_microphones(DUMP),
        vec![
            Microphone {
                id: "alsa_input.usb-Studio_Headset-00.mono-fallback".to_owned(),
                label: "Studio Headset Mono".to_owned()
            },
            Microphone {
                id: "bluez_input.headset".to_owned(),
                label: "Earbuds".to_owned()
            }
        ]
    );
}

#[test]
fn a_broken_dump_lists_nothing() {
    assert!(parse_microphones("not json").is_empty());
    assert!(parse_microphones("{}").is_empty());
}

#[test]
fn the_recorder_writes_raw_16_khz_mono_float_to_stdout() {
    let args = record_args(None);
    assert_eq!(args.last().map(String::as_str), Some("-"));
    for pair in [
        ["--rate", "16000"],
        ["--channels", "1"],
        ["--format", "f32"],
    ] {
        assert!(args.windows(2).any(|w| w[0] == pair[0] && w[1] == pair[1]));
    }
    assert!(args.contains(&"--raw".to_owned()));
    assert!(!args.contains(&"--target".to_owned()));
    let targeted = record_args(Some("bluez_input.headset"));
    assert!(targeted
        .windows(2)
        .any(|w| w[0] == "--target" && w[1] == "bluez_input.headset"));
}

#[test]
fn a_sample_cut_between_reads_waits_for_its_rest() {
    let bytes = [1u8, 2, 3, 4, 5, 6];
    assert_eq!(whole_samples(&bytes), (&bytes[..4], &bytes[4..]));
    assert_eq!(whole_samples(&bytes[..3]), (&bytes[..0], &bytes[..3]));
}

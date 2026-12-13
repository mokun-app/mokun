//! The tray glyph rasters (`scripts/build-tray-icons.mjs` writes them from the
//! SVG masters) embedded into the binary and decoded to RGBA for tauri.

#[cfg(not(target_os = "linux"))]
use tauri::image::Image;

use super::policy::{nearest_frame, Tone};

macro_rules! frames {
    ($glyph:literal, $tone:literal) => {
        [
            (
                16,
                include_bytes!(concat!("../../icons/tray/", $glyph, "-", $tone, "-16.png"))
                    .as_slice(),
            ),
            (
                20,
                include_bytes!(concat!("../../icons/tray/", $glyph, "-", $tone, "-20.png"))
                    .as_slice(),
            ),
            (
                24,
                include_bytes!(concat!("../../icons/tray/", $glyph, "-", $tone, "-24.png"))
                    .as_slice(),
            ),
            (
                32,
                include_bytes!(concat!("../../icons/tray/", $glyph, "-", $tone, "-32.png"))
                    .as_slice(),
            ),
            (
                40,
                include_bytes!(concat!(
                    "../../icons/tray/",
                    $glyph,
                    "-",
                    $tone,
                    "-20@2x.png"
                ))
                .as_slice(),
            ),
            (
                48,
                include_bytes!(concat!("../../icons/tray/", $glyph, "-", $tone, "-48.png"))
                    .as_slice(),
            ),
            (
                64,
                include_bytes!(concat!(
                    "../../icons/tray/",
                    $glyph,
                    "-",
                    $tone,
                    "-32@2x.png"
                ))
                .as_slice(),
            ),
            (
                96,
                include_bytes!(concat!(
                    "../../icons/tray/",
                    $glyph,
                    "-",
                    $tone,
                    "-48@2x.png"
                ))
                .as_slice(),
            ),
        ]
    };
}

type FrameSet = [(u32, &'static [u8]); 8];

const PLAIN_BLACK: FrameSet = frames!("mokun-tray", "black");
const PLAIN_WHITE: FrameSet = frames!("mokun-tray", "white");
const ATTENTION_BLACK: FrameSet = frames!("mokun-tray-attention", "black");
const ATTENTION_WHITE: FrameSet = frames!("mokun-tray-attention", "white");

fn frame_set(attention: bool, tone: Tone) -> &'static FrameSet {
    match (attention, tone) {
        (false, Tone::Black) => &PLAIN_BLACK,
        (false, Tone::White) => &PLAIN_WHITE,
        (true, Tone::Black) => &ATTENTION_BLACK,
        (true, Tone::White) => &ATTENTION_WHITE,
    }
}

/// PNG bytes of the frame nearest to `pixels`.
pub fn frame_bytes(attention: bool, tone: Tone, pixels: u32) -> &'static [u8] {
    let wanted = nearest_frame(pixels);
    frame_set(attention, tone)
        .iter()
        .find(|(size, _)| *size == wanted)
        .map(|(_, bytes)| *bytes)
        .unwrap_or_default()
}

/// RGBA pixels and size of the frame nearest to `pixels`; `None` only if the
/// embedded PNG is broken.
pub fn decode_rgba(attention: bool, tone: Tone, pixels: u32) -> Option<(Vec<u8>, u32, u32)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(frame_bytes(attention, tone, pixels)));
    decoder.set_transformations(png::Transformations::EXPAND);
    let mut reader = decoder.read_info().ok()?;
    let mut buffer = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buffer).ok()?;
    if info.color_type != png::ColorType::Rgba || info.bit_depth != png::BitDepth::Eight {
        return None;
    }
    buffer.truncate(info.buffer_size());
    Some((buffer, info.width, info.height))
}

/// Decoded image for tauri's tray (Windows).
#[cfg(not(target_os = "linux"))]
pub fn tray_image(attention: bool, tone: Tone, pixels: u32) -> Option<Image<'static>> {
    let (rgba, width, height) = decode_rgba(attention, tone, pixels)?;
    Some(Image::new_owned(rgba, width, height))
}

/// RGBA to the ARGB32 byte order StatusNotifier pixmaps use (network order:
/// alpha first).
#[cfg(any(target_os = "linux", test))]
pub fn rgba_to_argb(rgba: &[u8]) -> Vec<u8> {
    let mut argb = rgba.to_vec();
    for pixel in argb.chunks_exact_mut(4) {
        pixel.rotate_right(1);
    }
    argb
}

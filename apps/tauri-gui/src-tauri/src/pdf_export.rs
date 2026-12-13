//! Minimal text PDF writer for transcript export (Swift `ChatExporter.exportPDF`
//! parity). Renders stripped HTML/plain text with Helvetica — no external crate.
//! Destination stays user-authored via the OS save dialog (`save_pdf_file`).

/// Convert export HTML (or plain text) into PDF 1.4 bytes.
pub fn html_to_pdf(html: &str) -> Vec<u8> {
    plain_text_to_pdf(&strip_html_to_text(html))
}

fn strip_html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    let mut in_entity = false;
    let mut entity = String::new();
    let lower = html.to_ascii_lowercase();
    let lower_bytes = lower.as_bytes();
    let mut i = 0;
    while i < html.len() {
        if lower[i..].starts_with("<style") || lower[i..].starts_with("<script") {
            let end_tag = if lower[i..].starts_with("<style") {
                "</style>"
            } else {
                "</script>"
            };
            if let Some(rel) = lower[i..].find(end_tag) {
                i += rel + end_tag.len();
                continue;
            }
        }
        let Some(c) = html[i..].chars().next() else {
            break;
        };
        let width = c.len_utf8();
        if in_entity {
            if c == ';' || entity.len() > 12 {
                out.push(decode_entity(&entity));
                entity.clear();
                in_entity = false;
                if c == ';' {
                    i += width;
                    continue;
                }
            } else {
                entity.push(c);
                i += width;
                continue;
            }
        }
        if c == '<' {
            in_tag = true;
            if lower_bytes.get(i..).is_some_and(|s| {
                s.starts_with(b"<br")
                    || s.starts_with(b"<p")
                    || s.starts_with(b"<div")
                    || s.starts_with(b"<h1")
                    || s.starts_with(b"<h2")
                    || s.starts_with(b"<section")
                    || s.starts_with(b"</p")
                    || s.starts_with(b"</div")
                    || s.starts_with(b"</h1")
                    || s.starts_with(b"</h2")
                    || s.starts_with(b"</section")
            }) && !out.ends_with('\n')
            {
                out.push('\n');
            }
            i += width;
            continue;
        }
        if c == '>' && in_tag {
            in_tag = false;
            i += width;
            continue;
        }
        if in_tag {
            i += width;
            continue;
        }
        if c == '&' {
            in_entity = true;
            entity.clear();
            i += width;
            continue;
        }
        out.push(c);
        i += width;
    }
    if in_entity && !entity.is_empty() {
        out.push(decode_entity(&entity));
    }
    let mut collapsed = String::new();
    let mut blank = 0;
    for line in out.lines() {
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            blank += 1;
            if blank <= 2 {
                collapsed.push('\n');
            }
        } else {
            blank = 0;
            collapsed.push_str(trimmed);
            collapsed.push('\n');
        }
    }
    collapsed
}

fn decode_entity(name: &str) -> char {
    match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" | "#39" => '\'',
        "nbsp" => ' ',
        _ => {
            if let Some(num) = name.strip_prefix('#') {
                let parsed =
                    if let Some(hex) = num.strip_prefix('x').or_else(|| num.strip_prefix('X')) {
                        u32::from_str_radix(hex, 16)
                    } else {
                        num.parse::<u32>()
                    };
                if let Ok(code) = parsed {
                    return char::from_u32(code).unwrap_or('?');
                }
            }
            '?'
        }
    }
}

/// Lay out WinAnsi-safe text across US Letter pages (72 pt = 1 in).
pub fn plain_text_to_pdf(text: &str) -> Vec<u8> {
    const PAGE_W: f64 = 612.0;
    const PAGE_H: f64 = 792.0;
    const MARGIN: f64 = 54.0;
    const FONT_SIZE: f64 = 11.0;
    const LINE_H: f64 = 14.0;
    const MAX_CHARS: usize = 90;

    let lines = wrap_lines(text, MAX_CHARS);
    let usable = PAGE_H - 2.0 * MARGIN;
    let lines_per_page = ((usable / LINE_H).floor() as usize).max(1);
    let page_slices: Vec<Vec<String>> = if lines.is_empty() {
        vec![vec![]]
    } else {
        lines
            .chunks(lines_per_page)
            .map(|chunk| chunk.to_vec())
            .collect()
    };

    let mut objects: Vec<Vec<u8>> = Vec::new();
    objects.push(b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    objects.push(Vec::new()); // Pages — filled after kids
    objects.push(
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
            .to_vec(),
    );

    let mut kids = Vec::new();
    for page_lines in &page_slices {
        let content_obj_id = objects.len() + 1;
        let page_obj_id = objects.len() + 2;
        let mut stream_body = b"BT\n/F1 11 Tf\n".to_vec();
        let mut y = PAGE_H - MARGIN - FONT_SIZE;
        for line in page_lines {
            stream_body.extend(format!("1 0 0 1 {MARGIN:.2} {y:.2} Tm (").into_bytes());
            stream_body.extend(pdf_escape(line));
            stream_body.extend(b") Tj\n");
            y -= LINE_H;
        }
        stream_body.extend(b"ET\n");
        let mut content = format!("<< /Length {} >>\nstream\n", stream_body.len()).into_bytes();
        content.extend(stream_body);
        content.extend(b"endstream");
        objects.push(content);
        objects.push(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] \
                 /Contents {content_obj_id} 0 R /Resources << /Font << /F1 3 0 R >> >> >>"
            )
            .into_bytes(),
        );
        kids.push(format!("{page_obj_id} 0 R"));
    }

    objects[1] = format!(
        "<< /Type /Pages /Kids [{}] /Count {} >>",
        kids.join(" "),
        page_slices.len()
    )
    .into_bytes();

    assemble_pdf(&objects)
}

fn wrap_lines(text: &str, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    for paragraph in text.split('\n') {
        if paragraph.is_empty() {
            out.push(String::new());
            continue;
        }
        let mut rest = paragraph;
        while rest.chars().count() > max_chars {
            let mut split_at = max_chars;
            let prefix: String = rest.chars().take(max_chars).collect();
            if let Some(space) = prefix.rfind(' ') {
                if space > max_chars / 3 {
                    split_at = space;
                }
            }
            let (chunk, next) = split_at_chars(rest, split_at);
            out.push(chunk.trim_end().to_owned());
            rest = next.trim_start();
        }
        out.push(rest.to_owned());
    }
    out
}

fn split_at_chars(s: &str, n: usize) -> (String, &str) {
    let mut end = 0;
    for (i, (idx, _)) in s.char_indices().enumerate() {
        if i == n {
            end = idx;
            break;
        }
        end = s.len();
    }
    (s[..end].to_owned(), &s[end..])
}

/// Windows-1252 code points for 0x80..=0x9F (`None` = undefined, rendered `?`).
const WIN_ANSI_HIGH: [Option<char>; 32] = [
    Some('\u{20AC}'),
    None,
    Some('\u{201A}'),
    Some('\u{0192}'),
    Some('\u{201E}'),
    Some('\u{2026}'),
    Some('\u{2020}'),
    Some('\u{2021}'),
    Some('\u{02C6}'),
    Some('\u{2030}'),
    Some('\u{0160}'),
    Some('\u{2039}'),
    Some('\u{0152}'),
    None,
    Some('\u{017D}'),
    None,
    None,
    Some('\u{2018}'),
    Some('\u{2019}'),
    Some('\u{201C}'),
    Some('\u{201D}'),
    Some('\u{2022}'),
    Some('\u{2013}'),
    Some('\u{2014}'),
    Some('\u{02DC}'),
    Some('\u{2122}'),
    Some('\u{0161}'),
    Some('\u{203A}'),
    Some('\u{0153}'),
    None,
    Some('\u{017E}'),
    Some('\u{0178}'),
];

/// Map one char to its WinAnsi byte; unrepresentable chars become `?`.
fn win_ansi_byte(c: char) -> Option<u8> {
    match c as u32 {
        0x20..=0x7E | 0xA0..=0xFF => Some(c as u8),
        _ => WIN_ANSI_HIGH
            .iter()
            .position(|mapped| *mapped == Some(c))
            .map(|idx| 0x80 + idx as u8)
            .or(Some(b'?')),
    }
}

/// Escape one text line as WinAnsi bytes for a PDF literal string.
fn pdf_escape(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '\r' => {}
            '\t' => out.push(b' '),
            c if c.is_control() => {}
            '\\' | '(' | ')' => {
                out.push(b'\\');
                out.push(c as u8);
            }
            c => out.extend(win_ansi_byte(c)),
        }
    }
    out
}

fn assemble_pdf(objects: &[Vec<u8>]) -> Vec<u8> {
    let mut pdf = Vec::new();
    pdf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    let mut offsets = Vec::with_capacity(objects.len() + 1);
    offsets.push(0);
    for (i, obj) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
        pdf.extend_from_slice(obj);
        pdf.extend_from_slice(b"\nendobj\n");
    }
    let xref_at = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n",
            objects.len() + 1
        )
        .as_bytes(),
    );
    pdf
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_html_and_emits_pdf_header() {
        let html = r#"<!doctype html><html><head><style>body{color:red}</style></head>
<body><h1>Hello</h1><section class="turn"><div class="role">You</div>
<div class="text">Line &amp; more</div></section></body></html>"#;
        let pdf = html_to_pdf(html);
        assert!(pdf.starts_with(b"%PDF-1.4"));
        assert!(pdf.windows(5).any(|w| w == b"Hello"));
        assert!(pdf.windows(4).any(|w| w == b"Line"));
        assert!(pdf.windows(5).any(|w| w == b"%%EOF"));
    }

    #[test]
    fn non_ascii_html_does_not_panic_and_keeps_text() {
        let html = "<p>Grüße — „Café“ 日本語 😀</p><style>x{}</style><p>Ende</p>";
        let text = strip_html_to_text(html);
        assert!(text.contains("Grüße — „Café“ 日本語 😀"));
        assert!(text.contains("Ende"));
        let _ = html_to_pdf(html);
    }

    #[test]
    fn non_ascii_before_style_block_is_handled() {
        let text = strip_html_to_text("ü<style>a{}</style>ö<script>x</script>é");
        assert_eq!(text.trim(), "üöé");
    }

    #[test]
    fn latin1_text_is_written_as_win_ansi_bytes() {
        let pdf = plain_text_to_pdf("Grüße €5 – “ok”");
        assert!(pdf.windows(5).any(|w| w == b"Gr\xFC\xDFe"));
        assert!(pdf.windows(2).any(|w| w == b"\x80\x35"));
        assert!(pdf.windows(4).any(|w| w == b"\x96 \x93o"));
        assert!(!pdf.windows(2).any(|w| w == [0xC3, 0xBC]));
    }

    #[test]
    fn unrepresentable_chars_become_question_marks() {
        assert_eq!(pdf_escape("日本😀"), b"???".to_vec());
        assert_eq!(pdf_escape("a(b)\\\t\u{7}"), b"a\\(b\\)\\\\ ".to_vec());
    }

    #[test]
    fn stream_length_matches_encoded_bytes() {
        let pdf = plain_text_to_pdf("Grüße");
        let text = String::from_utf8_lossy(&pdf).into_owned();
        let len: usize = text
            .split("/Length ")
            .nth(1)
            .and_then(|rest| rest.split(' ').next())
            .and_then(|n| n.parse().ok())
            .expect("length");
        let start = pdf
            .windows(7)
            .position(|w| w == b"stream\n")
            .expect("stream")
            + 7;
        let end = pdf.windows(9).position(|w| w == b"endstream").expect("end");
        assert_eq!(end - start, len);
    }

    #[test]
    fn empty_text_still_valid_pdf() {
        let pdf = plain_text_to_pdf("");
        assert!(pdf.starts_with(b"%PDF-1.4"));
        assert!(pdf.windows(5).any(|w| w == b"%%EOF"));
    }
}

import AppKit
import Foundation
import PDFKit
import Testing

@testable import mokun_platform

private func scratchFolder() throws -> URL {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-pdf-test-\(UUID().uuidString)")
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}

/// The page the link on page 1 leads to.
private func linkedPage(_ document: PDFDocument) -> Int? {
  let link = document.page(at: 0)?.annotations.first
  let destination = link?.destination ?? (link?.action as? PDFActionGoTo)?.destination
  return destination?.page.map { document.index(for: $0) }
}

/// Two pages with one line each; page 1 links to page 2, a bookmark names it,
/// and both the document info and the XMP stream carry a title.
private func twoPagePdf(in folder: URL, title: String, second: String, packet: Data? = nil) throws -> URL {
  let data = NSMutableData()
  var box = CGRect(x: 0, y: 0, width: 595, height: 842)
  let consumer = try #require(CGDataConsumer(data: data as CFMutableData))
  let context = try #require(CGContext(consumer: consumer, mediaBox: &box, nil))
  let xmp = """
    <x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description>\(title)</dc:description>\
    <dc:creator><rdf:Seq><rdf:li>Jonas Beispiel</rdf:li></rdf:Seq></dc:creator></rdf:Description>\
    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreateDate="2026-01-02T03:04:05Z">\
    <xmp:ModifyDate>2026-01-02T03:04:05+01:00</xmp:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>
    """
  context.addDocumentMetadata((packet ?? Data(xmp.utf8)) as CFData)
  for text in ["public page", second] {
    context.beginPage(mediaBox: &box)
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: 14)]))
    context.textPosition = CGPoint(x: 72, y: 700)
    CTLineDraw(line, context)
    if text == "public page" {
      context.setDestination("second" as CFString, for: CGRect(x: 72, y: 600, width: 100, height: 20))
    } else {
      context.addDestination("second" as CFString, at: CGPoint(x: 0, y: 700))
    }
    context.endPage()
  }
  let bookmark: [CFString: Any] = [kCGPDFOutlineTitle: "Chapter \(title)", kCGPDFOutlineDestination: 2]
  CGPDFContextSetOutline(context, [kCGPDFOutlineChildren: [bookmark]] as CFDictionary)
  context.closePDF()

  let document = try #require(PDFDocument(data: data as Data))
  document.documentAttributes = [PDFDocumentAttribute.titleAttribute: title, PDFDocumentAttribute.authorAttribute: "Erika Muster"]
  let url = folder.appendingPathComponent("in.pdf")
  try #require(document.write(to: url))
  let written = try #require(PDFDocument(url: url))
  #expect(written.outlineRoot?.numberOfChildren == 1)
  #expect(linkedPage(written) == 1)
  return url
}

/// Whether `word` is spelled anywhere in the file, deflated streams included.
private func fileMentions(_ url: URL, _ word: String) throws -> Bool {
  let file = try Data(contentsOf: url)
  var blobs = [file]
  var from = file.startIndex
  while let start = file.range(of: Data("stream\n".utf8), in: from..<file.endIndex),
    let end = file.range(of: Data("endstream".utf8), in: start.upperBound..<file.endIndex)
  {
    if let plain = try? (Data(file[start.upperBound..<end.lowerBound].dropFirst(2)) as NSData).decompressed(using: .zlib) {
      blobs.append(plain as Data)
    }
    from = end.upperBound
  }
  let utf16 = word.data(using: .utf16BigEndian)!
  let needles = [Data(word.utf8), utf16] + [Data(word.utf8), utf16].flatMap { bytes in
    let hex = bytes.map { String(format: "%02x", $0) }.joined()
    return [Data(hex.utf8), Data(hex.uppercased().utf8)]
  }
  return blobs.contains { blob in needles.contains { blob.range(of: $0) != nil } }
}

private func edit(_ input: URL, _ ops: [[String: Any]]) throws -> (out: URL, changes: [String], failed: Int, notes: [String]) {
  let out = input.deletingLastPathComponent().appendingPathComponent("out.pdf")
  let result = try pdfEdit(["path": input.path, "out": out.path, "ops": ops])
  return (out, result["changes"] as? [String] ?? [], (result["failed"] as? [Any])?.count ?? 0, result["notes"] as? [String] ?? [])
}

@Test func redactCutsTheTextFromPagesBookmarksAndMetadata() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "Quimby offer", second: "Offer for Quimby")
  #expect(try fileMentions(input, "Quimby"))

  let result = try edit(input, [["op": "redact", "find": "quimby"]])

  #expect(result.failed == 0)
  #expect(result.changes.first?.contains("also removed from bookmark titles and document metadata") == true)
  #expect(try !fileMentions(result.out, "Quimby"))
  let saved = try #require(PDFDocument(url: result.out))
  #expect(saved.string?.contains("Quimby") == false)
  #expect(saved.string?.contains("public page") == true)
  #expect(saved.outlineRoot?.child(at: 0)?.label == "Chapter  offer")
  #expect(saved.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String == " offer")
  #expect(saved.documentAttributes?[PDFDocumentAttribute.authorAttribute] as? String == "Erika Muster")
}

@Test func redactRemovesTextThatOnlyNamesTheDocument() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "Quimby &amp; Sons", second: "plain page")

  let result = try edit(input, [["op": "redact", "find": "Quimby"]])

  #expect(result.failed == 1)
  #expect(result.changes == ["removed \"Quimby\" from bookmark titles and document metadata"])
  #expect(try !fileMentions(result.out, "Quimby"))
  let saved = try #require(PDFDocument(url: result.out))
  #expect(saved.string?.contains("plain page") == true)
  let bookmark = try #require(saved.outlineRoot?.child(at: 0))
  #expect(bookmark.label == "Chapter  &amp; Sons")
  #expect(bookmark.destination?.page.map { saved.index(for: $0) } == 1)
  #expect(linkedPage(saved) == 1)
}

@Test func redactKeepsMetadataThatDoesNotSayTheText() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "Annual report", second: "Offer for Quimby")

  let result = try edit(input, [["op": "redact", "find": "Quimby"]])

  #expect(result.changes.first?.contains("also removed") == false)
  #expect(try fileMentions(result.out, "Annual report"))
  #expect(PDFDocument(url: result.out)?.outlineRoot?.child(at: 0)?.label == "Chapter Annual report")
}

private func xmpData(_ url: URL) -> Data {
  let document = CGPDFDocument(url as CFURL)
  return withExtendedLifetime(document) {
    var stream: CGPDFStreamRef?
    var format = CGPDFDataFormat.raw
    guard let catalog = document?.catalog, CGPDFDictionaryGetStream(catalog, "Metadata", &stream),
      let stream, let data = CGPDFStreamCopyData(stream, &format) as Data?
    else { return Data() }
    return data
  }
}

private func xmpPacket(_ url: URL) -> String {
  String(decoding: xmpData(url), as: UTF8.self)
}

/// A packet as XMP writers wrap it, in `encoding`, after some leading whitespace.
private func wrappedPacket(_ encoding: String.Encoding) throws -> Data {
  let xml = """
    \n <?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
    <x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">\
    <dc:creator><rdf:Seq><rdf:li>Jonas Beispiel</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>
    <?xpacket end="w"?>
    """
  return try #require(xml.data(using: encoding))
}

private let permittedEncodings: [String.Encoding] = [.utf8, .utf16, .utf16BigEndian, .utf16LittleEndian, .utf32, .utf32BigEndian]

@Test(arguments: permittedEncodings)
func xmpValuesAreReadInEveryPermittedEncoding(encoding: String.Encoding) throws {
  let packet = try wrappedPacket(encoding)

  #expect(xmpVerdict(packet, "Jonas Beispiel") == .says)
  #expect(xmpVerdict(packet, "rdf") == .silent)
  #expect(xmpVerdict(packet, "adobe") == .silent)
}

@Test func redactReadsAUtf16Packet() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let packet = try wrappedPacket(.utf16)
  let named = try twoPagePdf(in: folder, title: "Annual report", second: "Signed by Jonas Beispiel, rdf", packet: packet)
  #expect(xmpData(named) == packet)

  let markup = try edit(named, [["op": "redact", "find": "rdf"]])

  #expect(markup.failed == 0)
  #expect(xmpData(markup.out) == packet)

  let name = try edit(named, [["op": "redact", "find": "Jonas Beispiel"]])

  #expect(name.failed == 0)
  #expect(name.changes.first?.contains("also removed from document metadata") == true)
  #expect(xmpData(name.out).isEmpty)
}

@Test func redactAppliesAndNotesAnUnreadablePacket() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let garbage = Data([0xC3, 0x28, 0x00, 0xFF, 0x51, 0x3C, 0x80, 0x81])
  let input = try twoPagePdf(in: folder, title: "Annual report", second: "Offer for Quimby", packet: garbage)

  let result = try edit(input, [["op": "redact", "find": "Quimby"]])

  #expect(result.failed == 0)
  #expect(result.changes.first?.hasPrefix("redacted 1 match") == true)
  #expect(result.notes == ["Note: the document metadata (XMP) could not be read, so it was not checked for \"Quimby\" and was left as it is."])
  #expect(xmpData(result.out) == garbage)
}

@Test func redactStillFailsWhenNothingIsFoundAndThePacketIsUnreadable() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "Annual report", second: "plain page", packet: Data([0xC3, 0x28, 0x00, 0xFF]))

  let result = try edit(input, [["op": "redact", "find": "Quimby"]])

  #expect(result.failed == 1)
  #expect(result.changes.isEmpty)
  #expect(result.notes.isEmpty)
  #expect(!FileManager.default.fileExists(atPath: result.out.path))
}

@Test(arguments: ["2026", "rdf", "adobe", "meta", "creator"])
func redactLeavesXmpThatOnlySpellsTheTextInMarkupOrDates(word: String) throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "Annual report", second: "Offer \(word) here")

  let result = try edit(input, [["op": "redact", "find": word]])

  #expect(result.failed == 0)
  #expect(result.changes.first?.contains("also removed") == false)
  #expect(xmpPacket(result.out).contains("Jonas Beispiel"))
}

@Test func redactRemovesANameThatOnlyXmpSays() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "Annual report", second: "Signed by Jonas Beispiel")
  #expect(xmpPacket(input).contains("Jonas Beispiel"))

  let result = try edit(input, [["op": "redact", "find": "Jonas Beispiel"]])

  #expect(result.failed == 0)
  #expect(result.changes.first?.contains("also removed from document metadata") == true)
  #expect(try !fileMentions(result.out, "Jonas Beispiel"))
}

@Test(arguments: [String.Encoding.utf8, .utf16, .utf16LittleEndian, .utf32BigEndian])
func aPacketWithADocumentTypeIsNeverExpanded(encoding: String.Encoding) throws {
  var entities = "<!ENTITY a0 \"Jo\">"
  for level in 1...9 {
    entities += "<!ENTITY a\(level) \"\(String(repeating: "&a\(level - 1);", count: 10))\">"
  }
  let packet = "<?xpacket begin=\"\"?><!DOCTYPE x [\(entities)<!ENTITY twice \"&a0;&a0;\">]><x>&twice;&a9;</x>"
  let data = try #require(packet.data(using: encoding))

  // Never parsed, so the entities stay unexpanded.
  #expect(xmpVerdict(data, "JoJo") == .unreadable)
}

@Test func extractedPagesLeaveTheOtherPagesBehind() throws {
  let folder = try scratchFolder()
  defer { try? FileManager.default.removeItem(at: folder) }
  let input = try twoPagePdf(in: folder, title: "ZEBRAQUARTZ title", second: "MARMOTOPAL page")
  let part = folder.appendingPathComponent("part.pdf")

  _ = try edit(input, [["op": "extract_pages", "pages": "1", "out": part.path]])

  #expect(PDFDocument(url: part)?.string?.contains("public page") == true)
  #expect(try !fileMentions(part, "MARMOTOPAL"))
  #expect(PDFDocument(url: part)?.string?.contains("MARMOTOPAL") == false)
  #expect(try !fileMentions(part, "ZEBRAQUARTZ"))
}

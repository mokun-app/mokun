// What names a PDF beside its pages: bookmark titles, the document info entries
// and the XMP stream. A text redaction cuts the searched text (any case) from them.

import CoreGraphics
import Foundation
import PDFKit

private func without(_ find: String, _ text: String) -> String {
  text.replacingOccurrences(of: find, with: "", options: .caseInsensitive)
}

private func scrubOutlineTitles(_ document: PDFDocument, _ find: String) -> Bool {
  var pending = document.outlineRoot.map { [$0] } ?? []
  var found = false
  while let item = pending.popLast() {
    if let label = item.label, without(find, label) != label {
      item.label = without(find, label)
      found = true
    }
    for index in 0..<item.numberOfChildren {
      if let child = item.child(at: index) { pending.append(child) }
    }
  }
  // PDFKit writes the source's outline back unless a page moved: put the first one back in its place.
  if found, let first = document.page(at: 0) {
    document.removePage(at: 0)
    document.insert(first, at: 0)
  }
  return found
}

private func scrubInfo(_ document: PDFDocument, _ find: String) -> Bool {
  var attributes = document.documentAttributes ?? [:]
  var found = false
  for (key, value) in attributes {
    if let text = value as? String, without(find, text) != text {
      attributes[key] = without(find, text)
      found = true
    } else if let list = value as? [String], list.map({ without(find, $0) }) != list {
      attributes[key] = list.map { without(find, $0) }
      found = true
    }
  }
  if found { document.documentAttributes = attributes }
  return found
}

/// A timestamp as XMP writes it; cutting digits out of one would leave another date.
private func isTimestamp(_ value: String) -> Bool {
  value.trimmingCharacters(in: .whitespacesAndNewlines)
    .wholeMatch(of: /\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)?/) != nil
}

/// Whether a text node or attribute value below `node` says `find`; element,
/// attribute and namespace names are markup.
private func xmlValuesHold(_ node: XMLNode, _ find: String) -> Bool {
  if node.kind == .text || node.kind == .attribute {
    guard let value = node.stringValue, !isTimestamp(value) else { return false }
    return value.range(of: find, options: .caseInsensitive) != nil
  }
  let attributes = (node as? XMLElement)?.attributes ?? []
  return (attributes + (node.children ?? [])).contains { xmlValuesHold($0, find) }
}

/// XMP never needs a document type, and the parser expands the entities one
/// declares without bound. Judged on the bytes without their NULs, which spells
/// the markup alike in UTF-8, -16 and -32; any other encoding could hide it.
private func isSafeToParse(_ data: Data) -> Bool {
  let text = String(decoding: data.filter { $0 != 0 }, as: UTF8.self)
  if text.contains("<!DOCTYPE") { return false }
  if let declared = text.firstMatch(of: /<\?xml\s[^>]*?encoding\s*=\s*["']([^"']*)/)?.1.lowercased(),
    !["utf-8", "utf-16", "utf-32"].contains(where: { declared.hasPrefix($0) })
  {
    return false
  }
  return text.drop { $0.isWhitespace || $0 == "\u{FEFF}" || $0 == "\u{FFFD}" }.hasPrefix("<")
}

/// Whether an XMP packet says `find`. One that is not parsed is searched whole.
func xmpMentions(_ data: Data, _ find: String) -> Bool {
  if isSafeToParse(data), let xml = try? XMLDocument(data: data, options: .nodeLoadExternalEntitiesNever) {
    return xmlValuesHold(xml, find)
  }
  guard let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .utf16) else { return true }
  return text.replacingOccurrences(of: "\0", with: "").range(of: find, options: .caseInsensitive) != nil
}

private func catalogXmp(_ document: CGPDFDocument?) -> Data? {
  // The catalog and its streams live only as long as their document.
  withExtendedLifetime(document) {
    var stream: CGPDFStreamRef?
    guard let catalog = document?.catalog, CGPDFDictionaryGetStream(catalog, "Metadata", &stream), let stream else { return nil }
    var format = CGPDFDataFormat.raw
    return CGPDFStreamCopyData(stream, &format) as Data?
  }
}

/// Cut `find` from bookmark titles and document info. Returns the places that
/// held it; the XMP stream is only reported here and leaves with `removeXmp`.
func scrubDocumentText(_ document: PDFDocument, find: String) -> [String] {
  let titles = scrubOutlineTitles(document, find)
  let info = scrubInfo(document, find)
  let xmp = catalogXmp(document.documentRef).map { xmpMentions($0, find) } ?? false
  return (titles ? ["bookmark titles"] : []) + (info || xmp ? ["document metadata"] : [])
}

/// The stream's bytes as written: plain or deflated; nil when neither can be read.
private func streamContent(_ object: Data) -> Data? {
  guard let start = object.range(of: Data("stream".utf8)),
    let end = object.range(of: Data("endstream".utf8), options: .backwards), start.upperBound < end.lowerBound
  else { return nil }
  var body = Data(object[start.upperBound..<end.lowerBound])
  while let first = body.first, first == 0x0D || first == 0x0A { body.removeFirst() }
  if object[..<start.lowerBound].range(of: Data("/FlateDecode".utf8)) == nil { return body }
  // The system inflater reads bare deflate, without the two zlib header bytes.
  return try? (Data(body.dropFirst(2)) as NSData).decompressed(using: .zlib) as Data
}

/// PDFKit copies the source's XMP stream into what it writes and offers no way
/// to drop it: every XMP object that says one of `finds` is emptied in the
/// written file, at the same length so the cross-reference offsets hold.
func removeXmp(mentioning finds: [String], from url: URL) throws {
  if finds.isEmpty { return }
  var file = try Data(contentsOf: url)
  var from = file.startIndex
  var emptied = false
  while let marker = file.range(of: Data("/Subtype /XML".utf8), in: from..<file.endIndex) {
    from = marker.upperBound
    guard let header = file.range(of: Data(" obj".utf8), options: .backwards, in: file.startIndex..<marker.lowerBound),
      let footer = file.range(of: Data("endobj".utf8), in: marker.upperBound..<file.endIndex)
    else { continue }
    let range = header.upperBound..<footer.lowerBound
    let content = streamContent(Data(file[range]))
    guard content.map({ data in finds.contains { xmpMentions(data, $0) } }) ?? true else { continue }
    var empty = Data("\n<< /Length 0 >>\nstream\n\nendstream\n".utf8)
    guard empty.count <= range.count else { continue }
    empty.append(Data(repeating: 0x20, count: range.count - empty.count))
    file.replaceSubrange(range, with: empty)
    emptied = true
  }
  if emptied { try file.write(to: url) }
  if let left = catalogXmp(CGPDFDocument(url as CFURL)), finds.contains(where: { xmpMentions(left, $0) }) {
    throw HelperError("the text could not be removed from the PDF's XMP metadata, so nothing was written")
  }
}

// PDF edits for `edit_document` (Chat-Cowork-Folder-Parity Phase 13) through
// PDFKit: page operations, text stamps, metadata, forms, password removal and
// secure redaction. Each op reports a change or the reason it failed; the
// document is written once at the end (temp file, then replace).

import AppKit
import CoreGraphics
import Foundation
import PDFKit

/// 1-based page list from a number, [Int] or "2-4, 7" (out-of-range pages dropped).
func pageNumbers(_ value: Any?, count: Int) -> [Int] {
  var pages: [Int] = []
  if let single = value as? Int {
    pages = [single]
  } else if let single = value as? Double {
    pages = [Int(single)]
  } else if let list = value as? [Int] {
    pages = list
  } else if let list = value as? [Double] {
    pages = list.map { Int($0) }
  } else if let text = value as? String {
    for part in text.split(separator: ",") {
      let bounds = part.split(separator: "-").compactMap { Int($0.trimmingCharacters(in: .whitespaces)) }
      if bounds.count == 2, bounds[0] <= bounds[1] {
        pages.append(contentsOf: bounds[0]...bounds[1])
      } else if let single = bounds.first {
        pages.append(single)
      }
    }
  }
  return pages.filter { $0 >= 1 && $0 <= count }
}

private func freeText(_ text: String, in bounds: CGRect, size: CGFloat, alpha: CGFloat, align: NSTextAlignment) -> PDFAnnotation {
  let annotation = PDFAnnotation(bounds: bounds, forType: .freeText, withProperties: nil)
  annotation.contents = text
  annotation.font = NSFont.boldSystemFont(ofSize: size)
  annotation.fontColor = NSColor(white: 0.25, alpha: alpha)
  annotation.color = .clear
  annotation.alignment = align
  let border = PDFBorder()
  border.lineWidth = 0
  annotation.border = border
  return annotation
}

/// Render a page with black boxes burned in (page space) → an image-only page.
private func redactedPage(_ page: PDFPage, rects: [CGRect], dpi: CGFloat) throws -> PDFPage {
  let box = page.bounds(for: .mediaBox)
  let rotated = page.rotation % 180 != 0
  let pageWidth = rotated ? box.height : box.width
  let pageHeight = rotated ? box.width : box.height
  let scale = dpi / 72
  let width = max(1, Int((pageWidth * scale).rounded()))
  let height = max(1, Int((pageHeight * scale).rounded()))
  guard let context = CGContext(
    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
  ) else { throw HelperError("cannot allocate a redaction bitmap") }
  context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  context.fill(CGRect(x: 0, y: 0, width: width, height: height))
  context.scaleBy(x: scale, y: scale)
  context.concatenate(page.transform(for: .mediaBox))
  page.draw(with: .mediaBox, to: context)
  context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
  for rect in rects { context.fill(rect.insetBy(dx: -1.5, dy: -1.5)) }
  guard let image = context.makeImage() else { throw HelperError("redaction render failed") }
  guard let result = PDFPage(image: NSImage(cgImage: image, size: NSSize(width: pageWidth, height: pageHeight))) else {
    throw HelperError("could not build the redacted page")
  }
  return result
}

/// The page redrawn (vectors kept) with `overlay` drawn on top in page space — a burned-in addition.
private func composited(_ page: PDFPage, overlay: (CGContext, CGRect) -> Void) throws -> PDFPage {
  let data = NSMutableData()
  var box = page.bounds(for: .mediaBox)
  let rotated = page.rotation % 180 != 0
  box = CGRect(x: 0, y: 0, width: rotated ? box.height : box.width, height: rotated ? box.width : box.height)
  guard let consumer = CGDataConsumer(data: data as CFMutableData),
    let context = CGContext(consumer: consumer, mediaBox: &box, nil)
  else { throw HelperError("cannot create a PDF context") }
  context.beginPage(mediaBox: &box)
  context.saveGState()
  context.concatenate(page.transform(for: .mediaBox))
  page.draw(with: .mediaBox, to: context)
  context.restoreGState()
  overlay(context, box)
  context.endPage()
  context.closePDF()
  guard let result = PDFDocument(data: data as Data)?.page(at: 0) else { throw HelperError("compositing produced no page") }
  return result
}

private func loadImage(_ path: String?) -> CGImage? {
  guard let path, let image = NSImage(contentsOfFile: path) else { return nil }
  var rect = CGRect(origin: .zero, size: image.size)
  return image.cgImage(forProposedRect: &rect, context: nil, hints: nil)
}

/// A rectangle in page space from top-left fractions {x, y, width, height} (0–1).
private func fractionRect(_ area: [String: Any], in box: CGRect) -> CGRect? {
  func value(_ key: String) -> CGFloat? {
    if let v = area[key] as? Double { return CGFloat(v) }
    if let v = area[key] as? Int { return CGFloat(v) }
    return nil
  }
  guard let x = value("x"), let y = value("y"), let w = value("width"), let h = value("height"),
    w > 0, h > 0, x >= 0, y >= 0, x + w <= 1.0001, y + h <= 1.0001
  else { return nil }
  return CGRect(x: box.minX + x * box.width, y: box.maxY - (y + h) * box.height, width: w * box.width, height: h * box.height)
}

/// Every page drawn into a fresh PDF — annotations and form fields become page content.
private func flattened(_ document: PDFDocument) throws -> PDFDocument {
  let data = NSMutableData()
  guard let consumer = CGDataConsumer(data: data as CFMutableData),
    let context = CGContext(consumer: consumer, mediaBox: nil, nil)
  else { throw HelperError("cannot create a PDF context") }
  for index in 0..<document.pageCount {
    guard let page = document.page(at: index) else { continue }
    var box = page.bounds(for: .mediaBox)
    let rotated = page.rotation % 180 != 0
    box = CGRect(x: 0, y: 0, width: rotated ? box.height : box.width, height: rotated ? box.width : box.height)
    context.beginPage(mediaBox: &box)
    context.concatenate(page.transform(for: .mediaBox))
    page.draw(with: .mediaBox, to: context)
    context.endPage()
  }
  context.closePDF()
  guard let result = PDFDocument(data: data as Data) else { throw HelperError("flattening produced no PDF") }
  return result
}

private func fillForm(_ document: PDFDocument, values: [String: Any]) -> (filled: [String], unknown: [String], names: [String]) {
  var names = Set<String>()
  var filled = Set<String>()
  for index in 0..<document.pageCount {
    guard let page = document.page(at: index) else { continue }
    for annotation in page.annotations {
      guard let name = annotation.fieldName else { continue }
      names.insert(name)
      guard let raw = values[name] else { continue }
      let text = raw as? String ?? (raw as? Bool).map { $0 ? "true" : "false" } ?? "\(raw)"
      switch annotation.widgetFieldType {
      case .text, .choice:
        annotation.widgetStringValue = text
        filled.insert(name)
      case .button:
        if annotation.widgetControlType == .checkBoxControl {
          let on = ["true", "yes", "ja", "1", "x", "on", "checked"].contains(text.lowercased())
          annotation.buttonWidgetState = on ? .onState : .offState
          // PDFKit writes the state into /V only and keeps /AS at Off, so every viewer would still
          // draw an empty box: set the appearance state to the on-state name as well.
          let onName = annotation.buttonWidgetStateString.isEmpty ? "Yes" : annotation.buttonWidgetStateString
          annotation.setValue(on ? onName : "Off", forAnnotationKey: .appearanceState)
          filled.insert(name)
        } else if annotation.widgetControlType == .radioButtonControl {
          let match = annotation.buttonWidgetStateString == text
          annotation.buttonWidgetState = match ? .onState : .offState
          if match { filled.insert(name) }
        }
      default:
        break
      }
    }
  }
  let unknown = values.keys.filter { !names.contains($0) }.sorted()
  return (filled.sorted(), unknown, names.sorted())
}

func pdfEdit(_ request: [String: Any]) throws -> [String: Any] {
  guard let path = request["path"] as? String, let out = request["out"] as? String else {
    throw HelperError("pdf-edit needs path and out")
  }
  guard var document = PDFDocument(url: URL(fileURLWithPath: path)) else { throw HelperError("cannot open the PDF") }
  let ops = (request["ops"] as? [[String: Any]]) ?? []
  var changes: [String] = []
  var failed: [[String: Any]] = []
  var outputs: [String] = []
  // What an applied op could not do.
  var notes: [String] = []
  // Split / extract write new files only; the source is rewritten only when an op changed it.
  var sourceChanged = false
  // PDFKit keeps the original encryption on write — a removed password needs a fresh document.
  var dropEncryption = false
  // Redacted texts the source's XMP stream may still say.
  var scrubbedFinds: [String] = []
  func fail(_ index: Int, _ op: String, _ reason: String) { failed.append(["index": index, "op": op, "reason": reason]) }

  if document.isLocked {
    let password = ops.first { ($0["op"] as? String) == "decrypt_with_password" }?["password"] as? String
    guard let password, document.unlock(withPassword: password) else {
      throw HelperError("the PDF is password-protected — add {op: \"decrypt_with_password\", password} with the password the user gave")
    }
  }
  for (index, op) in ops.enumerated() {
    let name = (op["op"] as? String) ?? ""
    let count = document.pageCount
    let changesBefore = changes.count
    defer { if changes.count > changesBefore && name != "extract_pages" && name != "split" { sourceChanged = true } }
    switch name {
    case "decrypt_with_password":
      if document.isEncrypted {
        dropEncryption = true
        changes.append("password protection removed (the new file is not encrypted)")
      } else {
        fail(index, name, "the PDF has no password")
      }
    case "merge":
      let paths = (op["paths"] as? [String]) ?? []
      var added = 0
      for input in paths {
        guard let other = PDFDocument(url: URL(fileURLWithPath: input)), !other.isLocked else {
          fail(index, name, "cannot open \(URL(fileURLWithPath: input).lastPathComponent) (missing or password-protected)")
          continue
        }
        let wanted = pageNumbers(op["pages"] ?? nil, count: other.pageCount)
        for number in (wanted.isEmpty ? Array(1...max(1, other.pageCount)) : wanted) {
          if let page = other.page(at: number - 1)?.copy() as? PDFPage {
            document.insert(page, at: document.pageCount)
            added += 1
          }
        }
      }
      if added > 0 { changes.append("appended \(added) page(s) from \(paths.count) file(s)") }
    case "delete_pages":
      let pages = Set(pageNumbers(op["pages"], count: count))
      if pages.isEmpty || pages.count >= count { fail(index, name, pages.isEmpty ? "no valid pages given" : "cannot delete every page"); continue }
      for number in pages.sorted(by: >) { document.removePage(at: number - 1) }
      changes.append("deleted page(s) \(pages.sorted().map(String.init).joined(separator: ", "))")
    case "reorder":
      let order = pageNumbers(op["order"], count: count)
      guard order.count == count, Set(order).count == count else {
        fail(index, name, "order must list every page 1…\(count) exactly once"); continue
      }
      let pages = order.compactMap { document.page(at: $0 - 1) }
      for i in (0..<count).reversed() { document.removePage(at: i) }
      for (i, page) in pages.enumerated() { document.insert(page, at: i) }
      changes.append("pages reordered: \(order.map(String.init).joined(separator: ","))")
    case "rotate":
      let degrees = (op["degrees"] as? Int) ?? Int((op["degrees"] as? Double) ?? 90)
      guard degrees % 90 == 0 else { fail(index, name, "degrees must be a multiple of 90"); continue }
      let pages = pageNumbers(op["pages"] ?? "1-\(count)", count: count)
      for number in pages {
        if let page = document.page(at: number - 1) { page.rotation = ((page.rotation + degrees) % 360 + 360) % 360 }
      }
      changes.append("rotated \(pages.count) page(s) by \(degrees)°")
    case "extract_pages", "split":
      let parts: [[String: Any]] = name == "split" ? ((op["parts"] as? [[String: Any]]) ?? []) : [op]
      for part in parts {
        guard let partOut = part["out"] as? String else { fail(index, name, "missing output path"); continue }
        let pages = pageNumbers(part["pages"], count: count)
        guard !pages.isEmpty else { fail(index, name, "no valid pages for \(URL(fileURLWithPath: partOut).lastPathComponent)"); continue }
        let extract = PDFDocument()
        for number in pages { if let page = document.page(at: number - 1)?.copy() as? PDFPage { extract.insert(page, at: extract.pageCount) } }
        guard extract.write(to: URL(fileURLWithPath: partOut)) else { fail(index, name, "could not write \(partOut)"); continue }
        outputs.append(partOut)
        changes.append("wrote pages \(pages.first!)–\(pages.last!) to \(URL(fileURLWithPath: partOut).lastPathComponent)")
      }
    case "watermark" where op["imagePath"] != nil:
      guard let image = loadImage(op["imagePath"] as? String) else { fail(index, name, "the watermark image could not be read (PNG or JPEG)"); continue }
      let alpha = CGFloat((op["opacity"] as? Double) ?? 0.25)
      let pages = pageNumbers(op["pages"] ?? "1-\(count)", count: count)
      for number in pages {
        guard let page = document.page(at: number - 1) else { continue }
        let stamped = try composited(page) { context, box in
          let scale = min(box.width * 0.6 / CGFloat(image.width), box.height * 0.6 / CGFloat(image.height))
          let size = CGSize(width: CGFloat(image.width) * scale, height: CGFloat(image.height) * scale)
          context.setAlpha(alpha)
          context.draw(image, in: CGRect(x: box.midX - size.width / 2, y: box.midY - size.height / 2, width: size.width, height: size.height))
        }
        document.removePage(at: number - 1)
        document.insert(stamped, at: number - 1)
      }
      changes.append("image watermark on \(pages.count) page(s) (drawn into the page)")
    case "sign":
      let pages = pageNumbers(op["page"] ?? count, count: count)
      guard let number = pages.first, let page = document.page(at: number - 1) else { fail(index, name, "no valid page to sign"); continue }
      let image = loadImage(op["imagePath"] as? String)
      let text = (op["text"] as? String).flatMap { $0.isEmpty ? nil : $0 }
      if image == nil && text == nil { fail(index, name, "sign needs a signature image or text"); continue }
      let position = (op["position"] as? String) ?? "bottom-right"
      let stamped = try composited(page) { context, box in
        let width = box.width * 0.3
        let height = image.map { CGFloat($0.height) * width / CGFloat($0.width) } ?? 0
        let x = position.hasSuffix("left") ? box.minX + 54 : box.maxX - 54 - width
        let top = position.hasPrefix("top")
        let y = top ? box.maxY - 54 - height : box.minY + 72
        if let image { context.draw(image, in: CGRect(x: x, y: y, width: width, height: height)) }
        if let text {
          let label = NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: 9), .foregroundColor: NSColor.darkGray])
          let line = CTLineCreateWithAttributedString(label)
          context.textPosition = CGPoint(x: x, y: top ? y - 14 : y - 14)
          CTLineDraw(line, context)
        }
      }
      document.removePage(at: number - 1)
      document.insert(stamped, at: number - 1)
      changes.append("visual signature on page \(number) (an image/text stamp — not a digital signature)")
    case "watermark":
      guard let text = op["text"] as? String, !text.isEmpty else { fail(index, name, "watermark needs text or image"); continue }
      let alpha = CGFloat((op["opacity"] as? Double) ?? 0.25)
      let pages = pageNumbers(op["pages"] ?? "1-\(count)", count: count)
      for number in pages {
        guard let page = document.page(at: number - 1) else { continue }
        let bounds = page.bounds(for: .cropBox)
        let size = max(18, min(bounds.width, bounds.height) / CGFloat(max(6, text.count)) * 1.6)
        let rect = CGRect(x: bounds.minX, y: bounds.midY - size, width: bounds.width, height: size * 2)
        page.addAnnotation(freeText(text, in: rect, size: size, alpha: alpha, align: .center))
      }
      changes.append("watermark \"\(text)\" on \(pages.count) page(s) (as annotations — removable in a PDF editor)")
    case "stamp_page_numbers":
      let format = (op["format"] as? String) ?? "{n} / {total}"
      for number in 1...max(1, count) {
        guard let page = document.page(at: number - 1) else { continue }
        let bounds = page.bounds(for: .cropBox)
        let label = format.replacingOccurrences(of: "{n}", with: "\(number)").replacingOccurrences(of: "{total}", with: "\(count)")
        page.addAnnotation(freeText(label, in: CGRect(x: bounds.minX, y: bounds.minY + 14, width: bounds.width, height: 16), size: 9, alpha: 0.9, align: .center))
      }
      changes.append("page numbers stamped on \(count) page(s)")
    case "set_metadata":
      var attributes = document.documentAttributes ?? [:]
      let keys: [(String, PDFDocumentAttribute)] = [("title", .titleAttribute), ("author", .authorAttribute), ("subject", .subjectAttribute), ("keywords", .keywordsAttribute)]
      var set: [String] = []
      for (key, attribute) in keys { if let value = op[key] as? String { attributes[attribute] = value; set.append(key) } }
      if set.isEmpty { fail(index, name, "set_metadata needs title, author, subject or keywords"); continue }
      document.documentAttributes = attributes
      changes.append("metadata set: \(set.joined(separator: ", "))")
    case "fill_form":
      let values = (op["values"] as? [String: Any]) ?? [:]
      let result = fillForm(document, values: values)
      if result.names.isEmpty { fail(index, name, "the PDF has no form fields (XFA forms are not supported)"); continue }
      if !result.filled.isEmpty { changes.append("filled \(result.filled.count) field(s): \(result.filled.joined(separator: ", "))") }
      if !result.unknown.isEmpty { fail(index, name, "unknown field(s) \(result.unknown.joined(separator: ", ")) — fields are: \(result.names.joined(separator: ", "))") }
    case "flatten":
      document = try flattened(document)
      changes.append("flattened: annotations and form fields are now part of the page content")
    case "redact" where op["find"] == nil:
      // Region redaction: whole pages, or one area in top-left fractions — for scans without a text layer.
      var byPage: [Int: [CGRect]] = [:]
      if let area = op["area"] as? [String: Any] {
        let number = pageNumbers(area["page"] ?? 1, count: count).first ?? 0
        guard let page = document.page(at: number - 1), let rect = fractionRect(area, in: page.bounds(for: .mediaBox)) else {
          fail(index, name, "area needs page and x, y, width, height as fractions of the page (0–1, from the top-left)"); continue
        }
        byPage[number - 1] = [rect]
      } else {
        for number in pageNumbers(op["pages"], count: count) {
          if let page = document.page(at: number - 1) { byPage[number - 1] = [page.bounds(for: .mediaBox)] }
        }
      }
      if byPage.isEmpty { fail(index, name, "redact needs find, pages or area"); continue }
      for (number, rects) in byPage.sorted(by: { $0.key < $1.key }) {
        guard let page = document.page(at: number) else { continue }
        let replacement = try redactedPage(page, rects: rects, dpi: 200)
        document.removePage(at: number)
        document.insert(replacement, at: number)
      }
      let pages = byPage.keys.sorted().map { String($0 + 1) }.joined(separator: ", ")
      changes.append("redacted \(op["area"] != nil ? "an area" : "whole page(s)") on page(s) \(pages) — those pages are now images (their content is gone, not hidden)")
    case "redact":
      guard let find = op["find"] as? String, !find.isEmpty else { fail(index, name, "redact needs find (the text to remove)"); continue }
      let selections = document.findString(find, withOptions: [.caseInsensitive])
      var byPage: [Int: [CGRect]] = [:]
      for selection in selections {
        for page in selection.pages {
          let number = document.index(for: page)
          byPage[number, default: []].append(selection.bounds(for: page))
        }
      }
      let (places, unchecked) = scrubDocumentText(document, find: find)
      if !places.isEmpty { scrubbedFinds.append(find) }
      let scrubbed = places.joined(separator: " and ")
      let notChecked = "the document metadata (XMP) could not be read, so it was not checked for \"\(find)\" and was left as it is"
      if byPage.isEmpty {
        // No page was redacted, so the op fails; what named it elsewhere still goes.
        var reason = "\"\(find)\" was not found in the text layer (scanned pages cannot be matched by text)"
        if !places.isEmpty {
          changes.append("removed \"\(find)\" from \(scrubbed)")
          reason += "; no page was redacted, it was only removed from \(scrubbed)"
        }
        fail(index, name, unchecked ? "\(reason); \(notChecked)" : reason)
        continue
      }
      // The pages are redacted, so the op is applied; only the XMP check is missing.
      if unchecked { notes.append("Note: \(notChecked).") }
      for (number, rects) in byPage.sorted(by: { $0.key < $1.key }) {
        guard let page = document.page(at: number) else { continue }
        let replacement = try redactedPage(page, rects: rects, dpi: 200)
        document.removePage(at: number)
        document.insert(replacement, at: number)
      }
      let pages = byPage.keys.sorted().map { String($0 + 1) }.joined(separator: ", ")
      let also = places.isEmpty ? "" : "; also removed from \(scrubbed)"
      changes.append("redacted \(selections.count) match(es) of \"\(find)\" on page(s) \(pages) — those pages are now images (their text is gone, not hidden)\(also)")
    default:
      fail(index, name, "\"\(name)\" is not a PDF op")
    }
  }
  let target = URL(fileURLWithPath: out)
  let temp = target.deletingLastPathComponent().appendingPathComponent(".mokun-\(UUID().uuidString).pdf")
  if sourceChanged && dropEncryption {
    let fresh = PDFDocument()
    for index in 0..<document.pageCount {
      if let page = document.page(at: index)?.copy() as? PDFPage { fresh.insert(page, at: fresh.pageCount) }
    }
    fresh.documentAttributes = document.documentAttributes
    document = fresh
  }
  if sourceChanged {
    defer { try? FileManager.default.removeItem(at: temp) }
    guard document.write(to: temp) else { throw HelperError("could not write the edited PDF") }
    try removeXmp(mentioning: scrubbedFinds, from: temp)
    _ = try FileManager.default.replaceItemAt(target, withItemAt: temp)
  }
  return ["pages": document.pageCount, "changes": changes, "failed": failed, "notes": notes, "outputs": outputs, "written": sourceChanged]
}

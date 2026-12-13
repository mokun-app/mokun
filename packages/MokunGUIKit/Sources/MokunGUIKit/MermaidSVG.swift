import Foundation

/// Reads and prepares the SVG string Mermaid returns. Mermaid draws `width="100%"`
/// with a `max-width` style; the viewBox is the only reliable natural size.
public enum MermaidSVG {
    /// The root element's viewBox, falling back to pixel `width`/`height` attributes.
    public static func naturalSize(of svg: String) -> MermaidSize? {
        guard let tag = rootTag(in: svg) else { return nil }
        if let parts = viewBox(in: tag) {
            let size = MermaidSize(width: parts[2], height: parts[3])
            if size.isUsable { return size }
        }
        guard let width = pixels(attribute("width", in: tag)), let height = pixels(attribute("height", in: tag)) else {
            return nil
        }
        let size = MermaidSize(width: width, height: height)
        return size.isUsable ? size : nil
    }

    /// A self-contained file: explicit pixel size, namespace, no `max-width`, and a
    /// background rectangle so the picture reads the same on any surface.
    public static func standalone(_ svg: String, background: String) -> String {
        guard let size = naturalSize(of: svg), let tag = rootTag(in: svg), let range = svg.range(of: tag) else {
            return svg
        }
        var rewritten = replacingAttribute("width", with: format(size.width), in: tag)
        rewritten = replacingAttribute("height", with: format(size.height), in: rewritten)
        if attribute("xmlns", in: rewritten) == nil {
            rewritten = rewritten.replacingOccurrences(of: "<svg", with: "<svg xmlns=\"http://www.w3.org/2000/svg\"")
        }
        rewritten = rewritten.replacingOccurrences(
            of: #"max-width:\s*[\d.]+px;?"#,
            with: "",
            options: .regularExpression
        )
        let origin = viewBox(in: tag).map { (x: $0[0], y: $0[1]) } ?? (x: 0, y: 0)
        let rect = "<rect x=\"\(format(origin.x))\" y=\"\(format(origin.y))\" width=\"\(format(size.width))\" "
            + "height=\"\(format(size.height))\" fill=\"\(background)\"/>"
        var result = svg
        result.replaceSubrange(range, with: rewritten + rect)
        return result
    }

    // MARK: - Parsing

    private static func rootTag(in svg: String) -> String? {
        guard let start = svg.range(of: "<svg"), let end = svg[start.lowerBound...].firstIndex(of: ">") else {
            return nil
        }
        return String(svg[start.lowerBound...end])
    }

    private static func viewBox(in tag: String) -> [Double]? {
        let parts = (attribute("viewBox", in: tag) ?? "")
            .split(whereSeparator: { $0 == " " || $0 == "," }).compactMap { Double($0) }
        return parts.count == 4 ? parts : nil
    }

    private static func attribute(_ name: String, in tag: String) -> String? {
        let pattern = "(?<![\\w:-])\(name)\\s*=\\s*\"([^\"]*)\""
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: tag, range: NSRange(tag.startIndex..., in: tag)),
              let range = Range(match.range(at: 1), in: tag) else { return nil }
        return String(tag[range])
    }

    private static func replacingAttribute(_ name: String, with value: String, in tag: String) -> String {
        let pattern = "(?<![\\w:-])\(name)\\s*=\\s*\"[^\"]*\""
        if let range = tag.range(of: pattern, options: .regularExpression) {
            var result = tag
            result.replaceSubrange(range, with: "\(name)=\"\(value)\"")
            return result
        }
        return tag.replacingOccurrences(of: "<svg", with: "<svg \(name)=\"\(value)\"")
    }

    private static func pixels(_ raw: String?) -> Double? {
        guard let raw, !raw.contains("%") else { return nil }
        return Double(raw.replacingOccurrences(of: "px", with: "").trimmingCharacters(in: .whitespaces))
    }

    private static func format(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(format: "%.2f", value)
    }
}

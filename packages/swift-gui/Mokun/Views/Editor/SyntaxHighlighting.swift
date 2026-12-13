import SwiftUI
import Synchronization

/// A highlight together with the key (source, language, size, scheme) it was
/// computed for. A view renders it only while its current key still matches,
/// so text that has since changed never shows colors of the old text.
struct HighlightedCode {
    let key: String
    let text: AttributedString

    func text(for currentKey: String) -> AttributedString? {
        key == currentKey ? text : nil
    }
}

enum SyntaxHighlighter {

    // ── Supported languages ──────────────────────────────────────────

    static let supportedLanguages: Set<String> = [
        "swift","python","javascript","typescript",
        "rust","go","java","c","cpp",
        "bash","sql","css","kotlin","ruby","json","yaml","html",
        "php","csharp","r","dockerfile","toml","xml",
        "scala","lua","elixir","dart","powershell","graphql","scss","hcl",
        "haskell","ocaml","zig","erlang","clojure",
    ]

    static func normalize(_ lang: String) -> String {
        switch lang.lowercased().trimmingCharacters(in: .whitespacesAndNewlines) {
        case "js","jsx":                  return "javascript"
        case "ts","tsx":                  return "typescript"
        case "py","python3":              return "python"
        case "sh","shell","zsh","fish":   return "bash"
        case "c++","c_cpp":               return "cpp"
        case "rb":                        return "ruby"
        case "rs":                        return "rust"
        case "kt":                        return "kotlin"
        case "yml":                       return "yaml"
        case "cs","c#":                   return "csharp"
        case "ps1","psd1","psm1":         return "powershell"
        case "tf","terraform":            return "hcl"
        case "ex","exs":                  return "elixir"
        case "hs":                        return "haskell"
        case "ml","mli":                  return "ocaml"
        case "erl","hrl":                 return "erlang"
        case "clj","cljs","cljc","edn":   return "clojure"
        case "gql":                       return "graphql"
        case "sass":                      return "scss"
        case "docker","containerfile":    return "dockerfile"
        case let l:                       return l
        }
    }

    // ── Syntax colours (warm paper theme, as NSColor for AppKit scope) ─

    private static func kwColor(_: Bool) -> NSColor { MokunTheme.nsAccent }
    private static func strColor(_: Bool) -> NSColor { NSColor(MokunTheme.success) }
    /// The cache key carries the scheme, so these hues are fixed per scheme
    /// instead of staying dynamic.
    private static func resolved(_ color: NSColor, dark: Bool) -> NSColor {
        let appearance = NSAppearance(named: dark ? .darkAqua : .aqua) ?? NSAppearance.currentDrawing()
        var fixed = color
        appearance.performAsCurrentDrawingAppearance {
            fixed = NSColor(cgColor: color.cgColor) ?? color
        }
        return fixed
    }

    private static func cmtColor(_ d: Bool) -> NSColor { resolved(MokunTheme.syntaxComment, dark: d) }
    private static func numColor(_ d: Bool) -> NSColor { resolved(MokunTheme.syntaxNumber, dark: d) }
    private static func fnColor(_ d: Bool) -> NSColor { resolved(MokunTheme.syntaxFunction, dark: d) }
    private static func typeColor(_ d: Bool) -> NSColor { resolved(MokunTheme.syntaxType, dark: d) }
    private static func decoColor(_ d: Bool) -> NSColor { resolved(MokunTheme.syntaxDecorator, dark: d) }

    // ── Comment patterns ─────────────────────────────────────────────

    private static func commentPatterns(for lang: String) -> [(String, NSRegularExpression.Options)] {
        switch lang {
        case "python","ruby","bash","yaml","r","dockerfile","toml","elixir","graphql":
            return [(#"#[^\n]*"#, [])]
        case "php":
            return [(#"/\*[\s\S]*?\*/"#, []), (#"//[^\n]*"#, []), (#"#[^\n]*"#, [])]
        case "hcl":
            return [(#"/\*[\s\S]*?\*/"#, []), (#"//[^\n]*"#, []), (#"#[^\n]*"#, [])]
        case "powershell":
            return [(#"<#[\s\S]*?#>"#, []), (#"#[^\n]*"#, [])]
        case "sql","haskell":
            return [(#"--[^\n]*"#, []), (#"/\*[\s\S]*?\*/"#, [])]
        case "lua":
            return [(#"--\[\[[\s\S]*?\]\]"#, []), (#"--[^\n]*"#, [])]
        case "css":
            return [(#"/\*[\s\S]*?\*/"#, [])]
        case "scss":
            return [(#"//[^\n]*"#, []), (#"/\*[\s\S]*?\*/"#, [])]
        case "html","xml":
            return [(#"<!--[\s\S]*?-->"#, [])]
        case "ocaml":
            return [(#"\(\*[\s\S]*?\*\)"#, [])]
        case "erlang":
            return [(#"%[^\n]*"#, [])]
        case "clojure":
            return [(#";[^\n]*"#, [])]
        default:
            return [(#"//[^\n]*"#, []), (#"/\*[\s\S]*?\*/"#, [])]
        }
    }

    private static func stringPattern(for lang: String) -> String {
        switch lang {
        case "python","elixir":
            return #""""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'"#
        case "bash":
            return #""(?:[^"\\]|\\.)*"|'[^']*'"#
        case "sql","erlang","clojure","json":
            return #""(?:[^"\\]|\\.)*""#
        case "haskell","ocaml":
            return #""(?:[^"\\]|\\.)*"|'(?:[^\\']|\\.)'?"#
        default:
            return #""(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`"#
        }
    }

    // ── Caches ───────────────────────────────────────────────────────

    /// Compiled once per pattern: `highlight` runs per streamed code-block frame
    /// and per editor pause, and compiling ~10 expressions (one a sorted keyword
    /// alternation) dominated its cost.
    private static let regexTable = Mutex<[String: NSRegularExpression]>([:])

    private static func cachedRegex(
        _ pattern: String,
        _ options: NSRegularExpression.Options = [],
        key: String? = nil
    ) -> NSRegularExpression? {
        let tableKey = key ?? "\(options.rawValue)\u{0}\(pattern)"
        if let hit = regexTable.withLock({ $0[tableKey] }) { return hit }
        guard let made = try? NSRegularExpression(pattern: pattern, options: options) else { return nil }
        regexTable.withLock { $0[tableKey] = made }
        return made
    }

    /// Longest-first so a short keyword never shadows a longer one it prefixes.
    private static func keywordRegex(for lang: String) -> NSRegularExpression? {
        guard let kws = keywords[lang], !kws.isEmpty else { return nil }
        let key = "kw\u{0}\(lang)"
        if let hit = regexTable.withLock({ $0[key] }) { return hit }
        let esc = kws.sorted { $0.count > $1.count }
            .map { NSRegularExpression.escapedPattern(for: $0) }
        let pattern = "(?<![\\w.])(" + esc.joined(separator: "|") + ")(?![\\w])"
        return cachedRegex(pattern, key: key)
    }

    private final class HighlightBox: Sendable {
        let value: AttributedString?
        init(_ value: AttributedString?) { self.value = value }
    }

    /// Re-appearing code blocks (lazy lists, tab switches) hit this instead of
    /// re-running every pass. NSCache is thread-safe; `nonisolated(unsafe)`
    /// covers only the static binding under complete concurrency.
    private nonisolated(unsafe) static let resultCache: NSCache<NSString, HighlightBox> = {
        let cache = NSCache<NSString, HighlightBox>()
        cache.countLimit = 48
        return cache
    }()

    /// Larger sources (whole files in the editor) are not worth keeping alive.
    private static let resultCacheByteLimit = 24_000

    // ── Overlap bookkeeping ──────────────────────────────────────────

    /// Sorted, disjoint UTF-16 ranges claimed by comments and strings.
    private struct ProtectedRanges {
        private(set) var ranges: [Range<Int>] = []

        func intersects(_ range: Range<Int>) -> Bool {
            var lo = 0
            var hi = ranges.count
            while lo < hi {
                let mid = (lo + hi) / 2
                if ranges[mid].upperBound <= range.lowerBound { lo = mid + 1 } else { hi = mid }
            }
            return lo < ranges.count && ranges[lo].lowerBound < range.upperBound
        }

        /// `added` is ascending and disjoint from `ranges` (one regex pass's accepted matches).
        mutating func formUnion(_ added: [Range<Int>]) {
            guard !added.isEmpty else { return }
            guard !ranges.isEmpty else { ranges = added; return }
            var merged: [Range<Int>] = []
            merged.reserveCapacity(ranges.count + added.count)
            var i = 0
            var j = 0
            while i < ranges.count || j < added.count {
                if j >= added.count || (i < ranges.count && ranges[i].lowerBound < added[j].lowerBound) {
                    merged.append(ranges[i])
                    i += 1
                } else {
                    merged.append(added[j])
                    j += 1
                }
            }
            ranges = merged
        }
    }

    // ── Main entry ───────────────────────────────────────────────────

    static func highlight(
        code: String,
        language: String,
        fontSize: CGFloat,
        colorScheme: ColorScheme
    ) -> AttributedString? {
        let lang = normalize(language)
        guard supportedLanguages.contains(lang), !code.isEmpty else { return nil }

        guard code.utf8.count <= resultCacheByteLimit else {
            return highlightUncached(code: code, lang: lang, fontSize: fontSize, colorScheme: colorScheme)
        }
        let key = "\(lang)\u{1}\(fontSize)\u{1}\(colorScheme == .dark)\u{1}\(code)" as NSString
        if let hit = resultCache.object(forKey: key) { return hit.value }
        let built = highlightUncached(code: code, lang: lang, fontSize: fontSize, colorScheme: colorScheme)
        resultCache.setObject(HighlightBox(built), forKey: key)
        return built
    }

    /// Same result as `highlight`, computed off the calling actor: a streaming
    /// code block re-highlights on every reveal frame.
    /// A cancelled request that is still queued never starts, so superseded
    /// streaming frames do not pile up behind the current one.
    static func highlightOffMain(
        code: String,
        language: String,
        fontSize: CGFloat,
        colorScheme: ColorScheme
    ) async -> AttributedString? {
        let work = Task.detached(priority: .userInitiated) { () -> AttributedString? in
            guard !Task.isCancelled else { return nil }
            return SyntaxHighlighter.highlight(
                code: code, language: language, fontSize: fontSize, colorScheme: colorScheme)
        }
        return await withTaskCancellationHandler {
            await work.value
        } onCancel: {
            work.cancel()
        }
    }

    private static func highlightUncached(
        code: String,
        lang: String,
        fontSize: CGFloat,
        colorScheme: ColorScheme
    ) -> AttributedString? {
        let dark = colorScheme == .dark
        let monoRegular = NSFont.monospacedSystemFont(ofSize: fontSize, weight: .regular)
        let monoMedium  = NSFont.monospacedSystemFont(ofSize: fontSize, weight: .medium)
        let monoItalic: NSFont = {
            let desc = monoRegular.fontDescriptor.withSymbolicTraits(.italic)
            return NSFont(descriptor: desc, size: fontSize) ?? monoRegular
        }()
        let baseColor = MokunTheme.nsInk

        let ns = NSMutableAttributedString(string: code, attributes: [
            .font: monoRegular,
            .foregroundColor: baseColor
        ])

        var protected = ProtectedRanges()
        let fullRange = NSRange(location: 0, length: (code as NSString).length)

        func applyRegex(
            _ regex: NSRegularExpression?,
            capture: Int = 0,
            protect: Bool,
            color: NSColor,
            font: NSFont? = nil
        ) {
            guard let regex else { return }
            var attrs: [NSAttributedString.Key: Any] = [.foregroundColor: color]
            if let f = font { attrs[.font] = f }
            var claimed: [Range<Int>] = []
            for m in regex.matches(in: code, range: fullRange) {
                let nr = capture > 0 && m.numberOfRanges > capture ? m.range(at: capture) : m.range
                guard nr.location != NSNotFound, nr.length > 0 else { continue }
                let span = nr.location ..< nr.location + nr.length
                guard !protected.intersects(span) else { continue }
                if protect { claimed.append(span) }
                ns.addAttributes(attrs, range: nr)
            }
            protected.formUnion(claimed)
        }

        func apply(
            pattern: String,
            opts: NSRegularExpression.Options = [],
            capture: Int = 0,
            protect: Bool,
            color: NSColor,
            font: NSFont? = nil
        ) {
            applyRegex(
                cachedRegex(pattern, opts),
                capture: capture, protect: protect, color: color, font: font
            )
        }

        // 1. Comments and strings own text in source order: whichever starts first
        // wins, so `"http://x"` is a string and `// "quoted"` is a comment.
        var spans: [(range: NSRange, isComment: Bool)] = []
        let commentRegexes = commentPatterns(for: lang).map { cachedRegex($0.0, $0.1) }
        let stringRegex = cachedRegex(stringPattern(for: lang), [])
        for (regex, isComment) in commentRegexes.map({ ($0, true) }) + [(stringRegex, false)] {
            for match in regex?.matches(in: code, range: fullRange) ?? [] where match.range.length > 0 {
                spans.append((match.range, isComment))
            }
        }
        spans.sort { $0.range.location != $1.range.location ? $0.range.location < $1.range.location : $0.range.length > $1.range.length }
        var ownedUpTo = 0
        for span in spans where span.range.location >= ownedUpTo {
            ownedUpTo = NSMaxRange(span.range)
            protected.formUnion([span.range.location ..< ownedUpTo])
            ns.addAttributes(
                span.isComment
                    ? [.foregroundColor: cmtColor(dark), .font: monoItalic]
                    : [.foregroundColor: strColor(dark)],
                range: span.range
            )
        }

        // 3. Keywords (longest-first avoids partial matches)
        applyRegex(keywordRegex(for: lang), capture: 1, protect: false, color: kwColor(dark), font: monoMedium)

        // 4. Decorators  (@State, @property, @override, @module_attr …)
        if ["swift","python","typescript","javascript","java","kotlin",
            "elixir","dart","php","csharp"].contains(lang) {
            apply(pattern: #"@[A-Za-z_][A-Za-z0-9_]*"#, protect: false, color: decoColor(dark))
        }

        // 5. Numbers
        let noNumbers: Set<String> = ["dockerfile","graphql"]
        if !noNumbers.contains(lang) {
            apply(pattern: #"\b(0x[0-9a-fA-F_]+|0b[01_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?[fFlLuU]*)\b"#,
                  protect: false, color: numColor(dark))
        }

        // 6. Function / method calls
        let noFnCalls: Set<String> = ["css","scss","sql","toml","yaml","json","dockerfile","graphql","hcl"]
        if !noFnCalls.contains(lang) {
            apply(pattern: #"\b([a-z_][A-Za-z0-9_]*)\s*\("#, capture: 1,
                  protect: false, color: fnColor(dark))
        }

        // 7. PascalCase type names
        let noPascal: Set<String> = ["css","scss","sql","bash","yaml","json","dockerfile","toml","xml","html","hcl","erlang","clojure"]
        if !noPascal.contains(lang) {
            apply(pattern: #"\b([A-Z][A-Za-z0-9]{1,})\b"#, capture: 1,
                  protect: false, color: typeColor(dark))
        }

        // 8. CSS / SCSS property names and at-rules
        if lang == "css" || lang == "scss" {
            apply(pattern: #"^\s*([a-z-]+)\s*:"#, opts: .anchorsMatchLines,
                  capture: 1, protect: false, color: fnColor(dark))
            apply(pattern: #"@[a-z-]+"#, protect: false, color: kwColor(dark))
        }
        // SCSS $variables
        if lang == "scss" {
            apply(pattern: #"\$[A-Za-z_][A-Za-z0-9_-]*"#, protect: false, color: decoColor(dark))
        }

        // 9. HTML / XML: tag names, attribute names, punctuation
        if lang == "html" || lang == "xml" {
            apply(pattern: #"[<>/=]"#, protect: false, color: kwColor(dark))
            apply(pattern: #"</?([a-zA-Z][a-zA-Z0-9:_-]*)"#, capture: 1,
                  protect: false, color: fnColor(dark), font: monoMedium)
            apply(pattern: #"\b([a-zA-Z][a-zA-Z0-9:_-]*)(?=\s*=)"#, capture: 1,
                  protect: false, color: typeColor(dark))
            apply(pattern: #"(?i)<!doctype"#, protect: false, color: kwColor(dark))
        }

        // 10. PHP / PowerShell $variables
        if lang == "php" || lang == "powershell" {
            apply(pattern: #"\$[A-Za-z_][A-Za-z0-9_]*"#, protect: false, color: decoColor(dark))
        }

        // 11. TOML: section headers [table] and [[array]]
        if lang == "toml" {
            apply(pattern: #"^\s*\[{1,2}[^\]\n]+\]{1,2}"#, opts: .anchorsMatchLines,
                  protect: false, color: typeColor(dark))
            apply(pattern: #"^([A-Za-z_][A-Za-z0-9._-]*)(?=\s*=)"#, opts: .anchorsMatchLines,
                  capture: 1, protect: false, color: fnColor(dark))
        }

        // 12. HCL/Terraform: attribute names before =
        if lang == "hcl" {
            apply(pattern: #"^\s*([a-z_][a-z0-9_]*)(?=\s*=)"#, opts: .anchorsMatchLines,
                  capture: 1, protect: false, color: fnColor(dark))
        }

        // 13. Erlang: uppercase variables, atoms (:atom style)
        if lang == "erlang" {
            apply(pattern: #"\b([A-Z_][A-Za-z0-9_]*)\b"#, capture: 1,
                  protect: false, color: typeColor(dark))
        }

        return try? AttributedString(ns, including: \.appKit)
    }
}

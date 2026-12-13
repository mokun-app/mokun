import Foundation

/// Incremental display preparation for one streamed channel.
///
/// The pipeline (tool/channel markup strip, trim, hiding in-progress trailing
/// structures) only rewrites markup it finds and the END of the text. A prefix
/// that ends at a blank line — outside any ``` fence and `$$` block, and free
/// of markup tokens — is therefore final: it is prepared once, and each update
/// re-runs the pipeline only on the text after it. Whatever that argument does
/// not cover (markup in the prefix, a suffix that prepares to nothing) takes
/// the full pipeline, so the result matches it up to blank-line whitespace.
struct StreamTextPreparer {
    enum Channel {
        case answer
        case reasoning
    }

    struct Prepared: Equatable {
        var visible: String
        var bufferingTable: Bool

        static let empty = Prepared(visible: "", bufferingTable: false)
    }

    let channel: Channel
    private var lastRaw: String?
    private var lastHideTables = true
    private var lastResult = Prepared.empty
    private var scan = ScanState()

    /// Byte-level scan of `lastRaw`, resumable at `scannedBytes`.
    private struct ScanState {
        var scannedBytes = 0
        var stableBytes = 0
        var stablePrepared = ""
        var fenceMarkers = 0
        var mathMarkers = 0
        var sawMarkup = false
        var anyContent = false
        var lineHasContent = false
        var atLineStart = true
        var pendingBoundary = false
    }

    init(channel: Channel) {
        self.channel = channel
    }

    mutating func reset() {
        self = StreamTextPreparer(channel: channel)
    }

    mutating func prepare(_ raw: String, hideActiveTrailingTables: Bool = true) -> Prepared {
        if raw == lastRaw, hideActiveTrailingTables == lastHideTables { return lastResult }
        if hideActiveTrailingTables != lastHideTables
            || !Self.sharesPrefix(raw, lastRaw, bytes: scan.scannedBytes) {
            scan = ScanState()
        }
        lastRaw = raw
        lastHideTables = hideActiveTrailingTables
        advanceScan(over: raw)
        lastResult = compose(raw, hideActiveTrailingTables: hideActiveTrailingTables)
        return lastResult
    }

    // MARK: - Pipeline

    /// Reference pipeline over the whole text — the fallback, and the oracle in tests.
    static func fullPipeline(_ raw: String, channel: Channel, hideActiveTrailingTables: Bool = true) -> Prepared {
        if channel == .reasoning, looksLikeStructuredToolEnvelope(raw) { return .empty }
        let cleaned = clean(raw, channel: channel)
        guard !cleaned.isEmpty else { return .empty }
        return Prepared(
            visible: StreamingMarkdownReveal.visibleTarget(from: cleaned, hideActiveTrailingTables: hideActiveTrailingTables),
            bufferingTable: channel == .answer
                && hideActiveTrailingTables
                && StreamingMarkdownReveal.hasActiveTrailingTable(in: cleaned)
        )
    }

    private static func clean(_ text: String, channel: Channel) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        switch channel {
        case .answer:
            // Live bodies change every update — never memoized.
            return stripXmlToolMarkup(trimmed, memoize: false)
        case .reasoning:
            return stripReasoningContainerTags(trimmed)
        }
    }

    private func compose(_ raw: String, hideActiveTrailingTables: Bool) -> Prepared {
        if channel == .reasoning, looksLikeStructuredToolEnvelope(raw) { return .empty }
        guard scan.stableBytes > 0 else {
            return Self.fullPipeline(raw, channel: channel, hideActiveTrailingTables: hideActiveTrailingTables)
        }
        let start = raw.utf8.index(raw.utf8.startIndex, offsetBy: scan.stableBytes)
        let cleaned = Self.clean(String(raw[start...]), channel: channel)
        let visible = cleaned.isEmpty
            ? ""
            : StreamingMarkdownReveal.visibleTarget(from: cleaned, hideActiveTrailingTables: hideActiveTrailingTables)
        guard !visible.isEmpty else {
            // Hiding may now reach back into the prefix (e.g. a trailing table).
            return Self.fullPipeline(raw, channel: channel, hideActiveTrailingTables: hideActiveTrailingTables)
        }
        return Prepared(
            visible: scan.stablePrepared + visible,
            bufferingTable: channel == .answer
                && hideActiveTrailingTables
                && StreamingMarkdownReveal.hasActiveTrailingTable(in: cleaned)
        )
    }

    // MARK: - Scan

    private static func sharesPrefix(_ raw: String, _ previous: String?, bytes: Int) -> Bool {
        guard bytes > 0 else { return true }
        guard let previous, raw.utf8.count >= bytes, previous.utf8.count >= bytes else { return false }
        return raw.utf8.prefix(bytes).elementsEqual(previous.utf8.prefix(bytes))
    }

    private mutating func advanceScan(over raw: String) {
        guard !scan.sawMarkup else { return }
        let scanned: Void? = raw.utf8.withContiguousStorageIfAvailable { bytes in
            Self.scanBytes(bytes, state: &scan)
        }
        if scanned == nil {
            let bytes = Array(raw.utf8)
            bytes.withUnsafeBufferPointer { Self.scanBytes($0, state: &scan) }
        }
    }

    private static let space = UInt8(ascii: " ")
    private static let tab = UInt8(ascii: "\t")
    private static let carriageReturn = UInt8(ascii: "\r")
    private static let newline = UInt8(ascii: "\n")
    private static let backtick = UInt8(ascii: "`")
    private static let dollar = UInt8(ascii: "$")
    private static let lessThan = UInt8(ascii: "<")
    private static let closingBracket = UInt8(ascii: "]")

    /// Every markup token the answer/reasoning strippers act on starts with one
    /// of these (ASCII, compared case-insensitively). `<function` also covers
    /// `<functioncall` / `<function=`; `<think` covers `<thinking`.
    private static let markupTokens: [[UInt8]] = [
        "<tool_call", "</tool_call", "<function", "</function", "<parameter", "</parameter",
        "<think", "</think", "<|", "<channel", "</channel", "<message", "</message"
    ].map { Array($0.utf8) }
    private static let markupLookahead = markupTokens.map(\.count).max() ?? 0
    private static let reactToolsWord = Array("tools".utf8)

    private static func scanBytes(_ bytes: UnsafeBufferPointer<UInt8>, state: inout ScanState) {
        var index = state.scannedBytes
        let count = bytes.count
        defer { state.scannedBytes = index }
        while index < count {
            let byte = bytes[index]
            if byte == newline {
                if !state.lineHasContent, state.anyContent { state.pendingBoundary = true }
                state.lineHasContent = false
                state.atLineStart = true
                index += 1
                continue
            }
            if byte == space || byte == tab || byte == carriageReturn {
                // An indented line cannot start the stable suffix: the suffix
                // pipeline would trim its indentation.
                state.atLineStart = false
                index += 1
                continue
            }
            // Undecided until the lookahead has arrived; resume here next update.
            if byte == lessThan, index + markupLookahead > count { return }
            if byte == backtick, index + 2 >= count { return }
            if byte == dollar, index + 1 >= count { return }

            if state.atLineStart, state.pendingBoundary,
               state.fenceMarkers.isMultiple(of: 2), state.mathMarkers.isMultiple(of: 2) {
                acceptBoundary(at: index, bytes: bytes, state: &state)
            }
            state.pendingBoundary = false
            state.lineHasContent = true
            state.anyContent = true
            state.atLineStart = false

            if byte == backtick, bytes[index + 1] == backtick, bytes[index + 2] == backtick {
                state.fenceMarkers += 1
                index += 3
                continue
            }
            if byte == dollar, bytes[index + 1] == dollar {
                state.mathMarkers += 1
                index += 2
                continue
            }
            if byte == lessThan, startsMarkupToken(bytes, at: index) {
                state.sawMarkup = true
                return
            }
            if byte == closingBracket, endsReactToolsMarker(bytes, at: index) {
                state.sawMarkup = true
                return
            }
            index += 1
        }
    }

    private static func acceptBoundary(at index: Int, bytes: UnsafeBufferPointer<UInt8>, state: inout ScanState) {
        guard index > state.stableBytes else { return }
        // `index` is a line start (right after `\n`), so a grapheme boundary.
        let chunk = String(decoding: UnsafeBufferPointer(rebasing: bytes[state.stableBytes..<index]), as: UTF8.self)
        if state.stableBytes == 0 {
            state.stablePrepared = String(chunk.drop(while: { $0.isWhitespace }))
        } else {
            state.stablePrepared += chunk
        }
        state.stableBytes = index
    }

    private static func startsMarkupToken(_ bytes: UnsafeBufferPointer<UInt8>, at index: Int) -> Bool {
        markupTokens.contains { token in
            guard index + token.count <= bytes.count else { return false }
            for offset in 0..<token.count where asciiLower(bytes[index + offset]) != token[offset] {
                return false
            }
            return true
        }
    }

    private static func endsReactToolsMarker(_ bytes: UnsafeBufferPointer<UInt8>, at index: Int) -> Bool {
        let word = reactToolsWord
        guard index >= word.count else { return false }
        for offset in 0..<word.count where asciiLower(bytes[index - word.count + offset]) != word[offset] {
            return false
        }
        return true
    }

    private static func asciiLower(_ byte: UInt8) -> UInt8 {
        byte >= 65 && byte <= 90 ? byte + 32 : byte
    }
}

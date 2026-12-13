import Foundation

/// How the composer text combines with text that arrives while something else owns it: a rejected send
/// coming back, and dictation running while the person types.
enum ComposerTextMerge {
    /// A rejected send's text goes back first, then whatever was typed since.
    static func restored(rejected: String, current: String) -> String {
        let typed = current.trimmingCharacters(in: .whitespacesAndNewlines)
        let sent = rejected.trimmingCharacters(in: .whitespacesAndNewlines)
        if typed.isEmpty { return rejected }
        if sent.isEmpty || typed == sent { return current }
        return rejected + "\n" + current
    }
}

/// "Edit" on a sent message loads its text into the composer.
struct PendingMessageEdit: Equatable {
    let messageId: String
    let text: String
}

extension ComposerTextMerge {
    /// Loading a message for editing would throw away a draft the person typed (not the text of an edit already open).
    static func editReplacesDraft(_ composerText: String, editing: Bool) -> Bool {
        !editing && !composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

/// Dictation writes `base + transcript` into the composer. Text typed while it records becomes the new
/// base, so the transcript never overwrites an edit.
struct DictationMerge {
    private var base: String
    /// The composer text this merge wrote last; a different text means the person edited it.
    private var written: String?
    /// The part of the cumulative transcript already folded into `base`.
    private var consumed = ""
    private var lastTranscript = ""

    init(base: String) {
        self.base = base
    }

    mutating func apply(transcript: String, currentText: String) -> String {
        if let written, currentText != written {
            base = currentText
            consumed = lastTranscript
        }
        lastTranscript = transcript
        let spoken = transcript.hasPrefix(consumed) ? String(transcript.dropFirst(consumed.count)) : transcript
        let tail = spoken.trimmingCharacters(in: .whitespaces)
        let merged = tail.isEmpty ? base : (base.isEmpty ? tail : base + " " + tail)
        written = merged
        return merged
    }
}

/// The speech recognizer's locale: the person's first preferred language it can recognize.
enum RecognizerLocale {
    static func pick(preferred: [String], supported: [String]) -> String? {
        let normalized = supported.map { $0.replacingOccurrences(of: "_", with: "-") }
        for tag in preferred {
            let wanted = tag.replacingOccurrences(of: "_", with: "-")
            if let exact = normalized.first(where: { $0.caseInsensitiveCompare(wanted) == .orderedSame }) { return exact }
            if let sameLanguage = normalized.first(where: { languageCode($0) == languageCode(wanted) }) { return sameLanguage }
        }
        return nil
    }

    static func languageCode(_ tag: String) -> String {
        tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map { String($0).lowercased() } ?? ""
    }
}

import MokunGUIKit
import Foundation

/// The project home's chat list before layout: the project's chats under the sidebar's date groups
/// (`SessionListGrouping`), an automation's runs folded into one row (`ChatListFold`), and the facts a row adds
/// from data the home already holds. Pure.
enum ProjectHomeChatList {
    struct Group: Identifiable, Equatable {
        let bucket: SessionListGrouping.Bucket
        let items: [ChatListItem]
        var id: SessionListGrouping.Bucket { bucket }
    }

    /// `chats` are the project's rows in sidebar order; folds take the place of their first run's group.
    static func groups(_ chats: [SessionSummary], scope: String, now: Date = Date(), calendar: Calendar = .current) -> [Group] {
        SessionListGrouping.groups(chats, now: now, calendar: calendar).map { group in
            Group(bucket: group.bucket, items: ChatListFold.items(of: group.sessions, within: chats, scope: scope))
        }
    }

    /// How many files of the project each chat made, by chat id.
    static func fileCounts(_ entries: [ProjectArtifactEntry]) -> [String: Int] {
        var counts: [String: Int] = [:]
        for entry in entries {
            if let id = entry.chatSessionId { counts[id, default: 0] += 1 }
        }
        return counts
    }

    /// The row's date: the time today, the weekday within the last week, else the short date.
    static func dateText(millis: TimeInterval, now: Date = Date(), calendar: Calendar = .current, locale: Locale = UiFormattingLocale.current()) -> String {
        guard millis > 0 else { return "" }
        let date = Date(timeIntervalSince1970: millis / 1000)
        if calendar.isDate(date, inSameDayAs: now) {
            return date.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(locale))
        }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now)).day ?? 0
        if days > 0, days < 7 {
            return date.formatted(Date.FormatStyle().weekday(.abbreviated).locale(locale))
        }
        return date.formatted(Date.FormatStyle().month(.abbreviated).day().locale(locale))
    }

    /// A row's muted line without its leading repeat of the chat title; nil when nothing else is left.
    static func previewLine(_ preview: String?, title: String?) -> String? {
        guard let preview else { return nil }
        let rest = String(preview.dropFirst(titleEchoCount(in: preview, title: title ?? "")))
        return rest.isEmpty ? nil : rest
    }

    /// How many characters at the start of `text` only repeat `title` and the separators after it, 0 when the text
    /// does not begin with it. Letters and digits compare case-folded and punctuation between them is ignored, so
    /// the match needs no word list; the title must end on a word boundary (an unspaced script counts each
    /// character as one).
    static func titleEchoCount(in text: String, title: String) -> Int {
        let wanted = letters(of: title)
        guard !wanted.isEmpty else { return 0 }
        var matched = 0
        var count = 0
        var last: Character = " "
        var index = text.startIndex
        while index < text.endIndex, matched < wanted.count {
            let char = text[index]
            let own = letters(of: String(char))
            for letter in own {
                guard matched < wanted.count, letter == wanted[matched] else { return 0 }
                matched += 1
            }
            if !own.isEmpty { last = char }
            index = text.index(after: index)
            count += 1
        }
        guard matched == wanted.count else { return 0 }
        if index < text.endIndex, isWord(text[index]), !(isUnspaced(text[index]) && isUnspaced(last)) { return 0 }
        while index < text.endIndex, !isWord(text[index]) {
            index = text.index(after: index)
            count += 1
        }
        return count
    }

    private static func isWord(_ char: Character) -> Bool { char.isLetter || char.isNumber }

    private static func letters(of value: String) -> [Character] {
        Array(value.precomposedStringWithCompatibilityMapping.lowercased().filter(isWord))
    }

    private static func isUnspaced(_ char: Character) -> Bool {
        guard let code = char.unicodeScalars.first?.value else { return false }
        return (0x3400...0x9FFF).contains(code) || (0x3040...0x30FF).contains(code) || (0x0E00...0x0E7F).contains(code)
    }
}

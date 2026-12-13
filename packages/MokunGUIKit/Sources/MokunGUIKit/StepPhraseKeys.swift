import Foundation

/// The display-catalog keys behind a step's text (`phrases` on a presentation or
/// turn step). The step's own `title` already reads in the UI language, so a
/// client that must tell one kind of title from another branches on the key
/// here and never on the words. Absent key = data title (a path, a server name).
public struct StepPhraseKeys: Codable, Hashable, Sendable {
    public struct Ref: Codable, Hashable, Sendable {
        public let key: String

        public init(key: String) {
            self.key = key
        }
    }

    public var title: Ref?

    public init(title: Ref? = nil) {
        self.title = title
    }

    public init(titleKey: String) {
        self.title = Ref(key: titleKey)
    }
}

import Foundation
import os

/// What the paired computer is: the Mac app or the Linux/Windows app (same runtime). Copy that names the
/// connected computer uses `name`; copy shown before any computer is known is neutral.
enum HostKind: String, Codable, Equatable {
    case mac, pc

    /// The noun a sentence about the connected computer uses.
    var name: String { self == .mac ? "Mac" : "PC" }

    /// The desktop glyph of the picker and the saved-computer rows.
    var symbol: String { self == .mac ? "desktopcomputer" : "pc" }

    /// What a newly paired computer is called until the user renames it.
    static func defaultName(of kind: HostKind) -> String { String(localized: "My \(kind.name)") }

    /// The `host` of the runtime's /health answer; a runtime that predates the field is a Mac.
    static func parse(health body: Data) -> HostKind {
        struct Health: Decodable { let host: String? }
        let raw = (try? JSONDecoder().decode(Health.self, from: body))?.host
        return raw.flatMap(HostKind.init(rawValue:)) ?? .mac
    }

    /// The computer the app is connected to now, for copy built outside a view.
    static var current: HostKind {
        get { currentLock.withLock { $0 } }
        set { currentLock.withLock { $0 = newValue } }
    }

    private static let currentLock = OSAllocatedUnfairLock(initialState: HostKind.mac)
}

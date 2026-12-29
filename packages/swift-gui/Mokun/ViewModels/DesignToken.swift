// DesignToken.swift

import Foundation

/// A design token of the page (`getDesignPageTokens`): a `:root` custom property.
struct DesignToken: Equatable, Identifiable {
    enum Kind: String { case color, length, number, text }

    let name: String
    let value: String
    let kind: Kind
    let edited: Bool

    var id: String { name }

    static func decodeList(_ value: Any?) -> [DesignToken] {
        ((value as? [String: Any])?["tokens"] as? [[String: Any]] ?? []).compactMap { entry in
            guard let name = entry["name"] as? String, name.hasPrefix("--"),
                  let value = entry["value"] as? String else { return nil }
            return DesignToken(
                name: name,
                value: value,
                kind: Kind(rawValue: entry["kind"] as? String ?? "") ?? .text,
                edited: entry["edited"] as? Bool == true
            )
        }
    }
}

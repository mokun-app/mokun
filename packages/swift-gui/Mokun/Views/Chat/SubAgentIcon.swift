// Chat/SubAgentIcon.swift
// A sub-agent's coffee cup. Every surface (timeline, inspector, pet perch)
// draws it here, so the runtime's drink key resolves one way.

import AppKit
import SwiftUI

struct SubAgentIcon: View {
    /// The runtime's drink key (`SubAgentRunPresentation.icon`); nil or unknown draws the fallback cup.
    let key: String?
    let size: CGFloat

    static let fallbackKey = "espresso"

    var body: some View {
        Group {
            if let name = Self.assetName(for: key) {
                Image(name)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
            } else {
                MokunSymbolImage(name: "cup.and.saucer", pointSize: size * 0.6)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    /// Asset of `key`, else of the fallback; nil when the catalog holds neither.
    static func assetName(for key: String?) -> String? {
        let requested = key?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        for candidate in [requested, fallbackKey] {
            guard let candidate, !candidate.isEmpty else { continue }
            let name = "sub-agent-\(candidate)"
            if NSImage(named: name) != nil { return name }
        }
        return nil
    }
}

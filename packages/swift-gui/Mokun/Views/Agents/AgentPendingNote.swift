// Agents/AgentPendingNote.swift
// "Due since 08:00 · next try 08:07" and why the last attempt did not start, or "Did not run at 08:00 — …":
// under an agent row and in the editor header. Layout only; AgentPendingLine and AgentDidNotRunLine word the
// runtime's facts.

import SwiftUI

struct AgentPendingNote: View {
    let lines: [AgentPendingLine]

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    MokunSymbolImage(name: "clock.badge.exclamationmark", pointSize: MokunIconSize.tiny, weight: .semibold)
                        .accessibilityHidden(true)
                    Text(text(line))
                        .font(MokunType.chrome(MokunType.caption))
                        .lineLimit(2)
                }
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func text(_ line: AgentPendingLine) -> String {
        guard let reason = line.reason else { return line.headline }
        return "\(line.headline) · \(reason)"
    }
}

/// The latest occurrence that did not run, with the way to its reason: the check.
struct AgentDidNotRunNote: View {
    let line: AgentDidNotRunLine
    let onCheck: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                MokunSymbolImage(name: "exclamationmark.circle", pointSize: MokunIconSize.tiny, weight: .semibold)
                    .accessibilityHidden(true)
                Text(line.text)
                    .font(MokunType.chrome(MokunType.caption))
                    .lineLimit(2)
            }
            .foregroundStyle(MokunTheme.inkSecondary)
            .accessibilityElement(children: .combine)
            Button("Check now", action: onCheck)
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
                .pointerStyle(.link)
        }
    }
}

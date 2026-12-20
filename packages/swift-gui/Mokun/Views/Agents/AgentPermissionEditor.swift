// Agents/AgentPermissionEditor.swift
// "Allowed when unattended" as one card of one-row groups (Connections, Files & folders, Web, and
// Commands and rules once opened). Each rule is an editable chip marked in place against the saved
// agent; every change goes back through AgentEditorModel+Permissions. Layout only.

import SwiftUI

struct AgentPermissionEditor: View {
    @Bindable var model: AgentEditorModel
    @Environment(MokunAppState.self) private var appState
    /// The user opened "Commands and rules…" (or a reveal pointed into it).
    @State private var showsMore = false

    var body: some View {
        let diff = model.grantDiff
        let offers = model.grantOffers(diff: diff)
        settingsSection(
            String(localized: "Allowed when unattended"),
            accessory: { count(diff) },
            content: {
                ForEach(visibleGroups(diff, offers), id: \.self) { group in
                    AgentPermissionGroupView(
                        model: model,
                        group: group,
                        items: diff.items(in: group),
                        offers: offers.filter { $0.group == group },
                        onConnect: { appState.presentAppPage(.connectors) }
                    )
                }
                footer(opener: !showsMore && !holdsMore(diff, offers))
            }
        )
        .environment(\.agentShowsUsage, model.draft.savedName != nil || model.isReadOnly)
        .id(Self.anchor)
        .onChange(of: model.permissions.revealToken) { _, _ in showsMore = true }
    }

    static let anchor = "agent-permissions"

    private func holdsMore(_ diff: AgentGrantDiff, _ offers: [AgentGrantOffer]) -> Bool {
        !diff.items(in: .commands).isEmpty || offers.contains { $0.group == .commands }
    }

    /// Commands and rules stay folded until one exists or the user opens them.
    private func visibleGroups(_ diff: AgentGrantDiff, _ offers: [AgentGrantOffer]) -> [AgentGrantGroup] {
        AgentGrantGroup.allCases.filter { $0 != .commands || showsMore || holdsMore(diff, offers) }
    }

    @ViewBuilder
    private func count(_ diff: AgentGrantDiff) -> some View {
        if diff.showsAllowedCount {
            Text("\(diff.allowedCount) allowed")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    /// The quiet last line: what happens to everything else, and the opener of the folded group.
    private func footer(opener: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                MokunSymbolImage(name: "pause.circle", pointSize: MokunIconSize.inline, weight: .medium)
                    .accessibilityHidden(true)
                Text("Everything else pauses the run and asks you.")
            }
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            Spacer(minLength: 8)
            if opener {
                Button { showsMore = true } label: {
                    Text("Commands and rules…")
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(.isButton)
                .accessibilityValue(String(localized: "Collapsed"))
            }
        }
    }
}

/// Sticky bar under the editor while the draft grants differ from the saved ones.
struct AgentGrantChangeBar: View {
    @Bindable var model: AgentEditorModel

    var body: some View {
        let diff = model.grantDiff
        if !diff.isEmpty {
            HStack(spacing: 12) {
                Text(text(diff))
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                Spacer(minLength: 8)
                Button("Revert") { model.revertGrants() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
                    .mokunElevation(.float)
            )
            .padding(.horizontal, 28)
            .padding(.bottom, 16)
            .frame(maxWidth: 1100)
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .contain)
        }
    }

    private func text(_ diff: AgentGrantDiff) -> String {
        var parts: [String] = []
        if diff.added > 0 { parts.append(String(localized: "\(diff.added) rules added")) }
        if diff.removed > 0 { parts.append(String(localized: "\(diff.removed) rules removed")) }
        if diff.changed > 0 { parts.append(String(localized: "\(diff.changed) rules changed")) }
        return String(localized: "\(parts.joined(separator: " · ")) — not saved yet")
    }
}

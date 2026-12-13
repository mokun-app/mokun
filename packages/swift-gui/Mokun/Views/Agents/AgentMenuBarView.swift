// Agents/AgentMenuBarView.swift
// The menu bar item: the cup glyph (template image, dot while a run waits) and
// the panel with waiting runs, agents with their next run, Open and Quit.
// Layout only; the runtime composes the lists (`agentsStatus.tray`), AgentsBackgroundModel owns the actions.

import AppKit
import SwiftUI

/// The glyph of the status item, from the template assets (never coloured).
enum AgentMenuBarGlyph {
    static let side: CGFloat = 18

    static func image(attention: Bool) -> NSImage {
        let name = attention ? "menubar-icon-attention" : "menubar-icon"
        let source = NSImage(named: name) ?? NSImage()
        let image = (source.copy() as? NSImage) ?? source
        image.size = NSSize(width: side, height: side)
        image.isTemplate = true
        return image
    }
}

struct AgentMenuBarLabel: View {
    let model: AgentsBackgroundModel
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Image(nsImage: AgentMenuBarGlyph.image(attention: model.needsAttention))
            .accessibilityLabel(model.needsAttention ? String(localized: "Mokun — an automation waits for you") : "Mokun")
            .onAppear { model.openWindow = { openWindow(id: MokunApp.mainWindowId) } }
    }
}

struct AgentMenuBarContent: View {
    let model: AgentsBackgroundModel

    private var summary: AgentsStatus.Tray { model.tray }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if model.chatIsDown {
                Text("Chat is not running, so automations cannot be reached.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                Button { model.openChatRuntime() } label: { plainRow(String(localized: "Open Mokun Chat"), systemImage: "bubble.left") }
                    .buttonStyle(AgentMenuRowStyle())
            }
            if !summary.waiting.isEmpty {
                sectionLabel(String(localized: "Waiting for you"))
                ForEach(summary.waiting) { item in
                    Button { model.openChat(item.sessionId) } label: { waitingRow(item) }
                        .buttonStyle(AgentMenuRowStyle())
                }
            }
            if !summary.agents.isEmpty {
                sectionLabel(String(localized: "Automations"))
                ForEach(summary.agents) { row in agentRow(row) }
            }
            if summary.waiting.isEmpty && summary.agents.isEmpty && !model.chatIsDown {
                MokunEmptyState(compact: "No automations yet.")
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
            }
            Divider().opacity(MokunOpacity.faint).padding(.vertical, 4)
            if !summary.agents.isEmpty || summary.pausedAll {
                Button { model.setAllPaused(!summary.pausedAll) } label: {
                    plainRow(
                        summary.pausedAll ? String(localized: "Resume all automations") : String(localized: "Pause all automations"),
                        systemImage: summary.pausedAll ? "play.circle" : "pause.circle"
                    )
                }
                .buttonStyle(AgentMenuRowStyle())
            }
            Button { model.showMainWindow() } label: { plainRow(String(localized: "Open Mokun"), systemImage: "macwindow") }
                .buttonStyle(AgentMenuRowStyle())
            Button { model.quit() } label: { plainRow(String(localized: "Quit Mokun"), systemImage: "power") }
                .buttonStyle(AgentMenuRowStyle())
        }
        .padding(8)
        .frame(width: 400, alignment: .leading)
        .background(MokunTheme.panelBackground)
    }

    private func sectionLabel(_ title: String) -> some View {
        Text(title)
            .mokunSectionLabel()
            .padding(.horizontal, 10)
            .padding(.top, 6)
    }

    private func waitingRow(_ item: AgentsStatus.Tray.WaitingRow) -> some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: "hand.raised", size: MokunControlSize.compactIcon, tint: MokunTheme.accent)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if !item.label.isEmpty {
                    Text(item.label)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func agentRow(_ row: AgentsStatus.Tray.AgentRow) -> some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: row.paused || summary.pausedAll ? "pause" : "bolt", size: MokunControlSize.compactIcon, tint: MokunTheme.inkSecondary)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(row.title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if row.needsTrust {
                    Text("Needs your trust")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.danger)
                        .lineLimit(1)
                } else if row.paused || summary.pausedAll {
                    Text("Paused")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                } else if let next = row.nextRunText {
                    Text("Next: \(next)")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            Button("Run now") { model.runNow(row) }
                .disabled(model.starting.contains(row.id))
                .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .accessibilityElement(children: .contain)
    }

    private func plainRow(_ title: String, systemImage: String) -> some View {
        HStack(spacing: 10) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(width: MokunControlSize.compactIcon)
                .accessibilityHidden(true)
            Text(title)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
            Spacer(minLength: 0)
        }
    }
}

/// A row of the panel: soft hover fill, the whole row clickable.
private struct AgentMenuRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        AgentMenuRowBody(label: configuration.label, isPressed: configuration.isPressed)
    }
}

private struct AgentMenuRowBody<Label: View>: View {
    let label: Label
    let isPressed: Bool
    @State private var isHovered = false

    var body: some View {
        label
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(MokunTheme.accent.opacity(isPressed ? 0.18 : (isHovered ? 0.1 : 0)))
            )
            .contentShape(Rectangle())
            .onHover { isHovered = $0 }
    }
}

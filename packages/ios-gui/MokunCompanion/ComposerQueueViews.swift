import SwiftUI
import UIKit

// Follow-ups queued while a turn runs (runtime `composerQueue`, FIFO). Each
// row can be steered into the running agent at its next turn boundary,
// edited, or removed. Layout only — the runtime owns the queue.

struct ComposerQueueList: View {
    let items: [CompanionComposerQueueItem]
    @EnvironmentObject var api: CompanionAPI
    @State private var notice: String?
    @State private var editing: CompanionComposerQueueItem?
    @State private var editText = ""
    @State private var pendingSteerIds: Set<String> = []

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            HStack(spacing: CompanionSpace.s6) {
                Image(systemName: "text.append").companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
                    .accessibilityHidden(true)
                Text(items.count == 1 ? String(localized: "Queued follow-up") : String(localized: "Queued follow-ups · \(items.count)"))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                Spacer(minLength: 0)
                if items.count > 1 {
                    Button("Clear all") {
                        Haptics.tap()
                        Task { await api.removeQueuedFollowUp(id: nil) }
                    }
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                    .tint(CompanionTheme.inkSecondary)
                    .accessibilityLabel("Remove all queued follow-ups")
                }
            }
            .foregroundStyle(CompanionTheme.inkSecondary)
            ForEach(items, id: \.rowKey) { item in
                row(item)
            }
            if let notice {
                Text(notice)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.danger)
                    .transition(.opacity)
            }
        }
        .padding(.horizontal, CompanionSpace.s16)
        .padding(.vertical, CompanionSpace.s6)
        .alert("Edit follow-up", isPresented: editingBinding) {
            TextField("Message", text: $editText, axis: .vertical)
            Button("Cancel", role: .cancel) { editing = nil }
            Button("Save") {
                let target = editing
                editing = nil
                Task { await api.updateQueuedFollowUp(id: target?.id, text: editText) }
            }
        }
    }

    private var editingBinding: Binding<Bool> {
        Binding(get: { editing != nil }, set: { if !$0 { editing = nil } })
    }

    private func row(_ item: CompanionComposerQueueItem) -> some View {
        let steering = item.isSteering || pendingSteerIds.contains(item.rowKey)
        return HStack(alignment: .center, spacing: CompanionSpace.s8) {
            if item.hasAttachments {
                Image(systemName: "paperclip")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .accessibilityLabel("Has attachments")
            }
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(item.text)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(2)
                    .truncationMode(.tail)
                if !steering, let caption = item.steerBlockedCaption {
                    Text(caption)
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .lineLimit(2)
                        .truncationMode(.tail)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if steering {
                Label("Steering", systemImage: "arrow.turn.down.right")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .labelStyle(.titleAndIcon)
            } else {
                Button {
                    steer(item)
                } label: {
                    Label("Steer", systemImage: "arrow.turn.down.right")
                        .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                        .padding(.horizontal, CompanionSpace.s8)
                        .padding(.vertical, CompanionSpace.s4)
                        .background(Capsule().fill(CompanionTheme.chromeFill))
                }
                .buttonStyle(.plain)
                .foregroundStyle(item.canSteer ? CompanionTheme.ink : CompanionTheme.inkMuted)
                .disabled(!item.canSteer)
                .accessibilityLabel("Steer into the running turn")
                .accessibilityHint(item.isSteerable
                    ? String(localized: "Mokun reads this at its next step")
                    : String(localized: "Unavailable: runs after the current task"))
            }
            Button {
                Haptics.tap()
                Task { await api.removeQueuedFollowUp(id: item.id) }
            } label: {
                Image(systemName: "xmark")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .bold))
                    .hitTarget()
            }
            .buttonStyle(.plain)
            .foregroundStyle(CompanionTheme.inkSecondary)
            .accessibilityLabel("Remove queued follow-up")
        }
        .padding(.leading, CompanionSpace.s10)
        .padding(.trailing, CompanionSpace.s4)
        .padding(.vertical, CompanionSpace.s4)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
        .contextMenu {
            if item.id != nil, !steering {
                Button {
                    editText = item.text
                    editing = item
                } label: {
                    Label("Edit", systemImage: "pencil")
                }
            }
            Button {
                UIPasteboard.general.string = item.text
            } label: {
                Label("Copy", systemImage: "doc.on.doc")
            }
        }
    }

    private func steer(_ item: CompanionComposerQueueItem) {
        guard let id = item.id, item.canSteer else { return }
        Haptics.tap()
        pendingSteerIds.insert(item.rowKey)
        notice = nil
        Task {
            let refusal = await api.steerQueuedFollowUp(id: id)
            pendingSteerIds.remove(item.rowKey)
            if let refusal {
                withAnimation { notice = Self.steerRefusalText(refusal) }
            }
        }
    }

    nonisolated static func steerRefusalText(_ reason: String) -> String {
        switch reason {
        case "attachments_after_run":
            return String(localized: "Messages with attachments are sent after the turn finishes.")
        case "command_after_run":
            return String(localized: "Commands run after the current task.")
        case "goal_after_run":
            return String(localized: "/goal follow-ups run after the current task.")
        case "mcp_servers_after_run":
            return String(localized: "Follow-ups that add connectors run after the current task.")
        case "not_found":
            return String(localized: "That follow-up already left the queue.")
        case "no_reply":
            return String(localized: "The \(HostKind.current.name) did not answer — the follow-up stays queued.")
        default:
            return String(localized: "Couldn't steer this follow-up (\(reason)). It stays queued.")
        }
    }
}

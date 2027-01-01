// Chat/ComposerDockQueue.swift
// Queued follow-ups as a section of the composer dock, FIFO. Collapsed it is
// the next message and a count; expanded one 40 pt row per item with Steer
// (inject into the running agent at its next step), inline edit and remove.
// State and actions live in ComposerQueueViewModel; the runtime owns the
// queue. Tauri twin: apps/tauri-gui/src/features/chat/ComposerQueueList.tsx
// (same metrics).

import SwiftUI

/// Row and control metrics shared by every queue row (Tauri `QUEUE_METRICS`).
private enum ComposerQueueMetrics {
    /// One row: message text plus 32 pt actions with 4 pt air above and below.
    static let rowHeight: CGFloat = 40
    /// Steer pill, edit field and icon buttons (`MokunToolbarButton` default).
    static let controlHeight: CGFloat = MokunControlSize.regularIcon
}

struct ComposerDockQueue: View {
    let queue: [ComposerQueueItem]
    let model: ComposerQueueViewModel
    /// The only thing docked is this queue: a single message carries the "Queued" label in its own row.
    var labelsRow = false
    @FocusState private var editFocused: Bool
    @State private var editSelection: TextSelection?

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var isExpanded = false
    @State private var width: CGFloat = 0

    private var iconOnlySteer: Bool { ComposerQueueRowLayout.iconOnlySteer(width: width) }

    var body: some View {
        let rows = model.rows(for: queue)
        VStack(alignment: .leading, spacing: 2) {
            if rows.count > 1 && !isExpanded && model.editingId == nil {
                collapsedSummary(rows)
            } else {
                ForEach(rows) { row in
                    ComposerQueueHoverRow {
                        rowView(row)
                    }
                    .transition(.mokunAppear)
                }
                if rows.count > 1 { collapseButton }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    /// The next message and how many follow it; one click opens the rows.
    private func collapsedSummary(_ rows: [ComposerQueueRowPresentation]) -> some View {
        Button { isExpanded = true } label: {
            HStack(spacing: 8) {
                Text(rows.first?.displayText ?? "")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 8)
                Text("+\(rows.count - 1)")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Image(systemName: "chevron.down")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: ComposerQueueMetrics.rowHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help("Show all queued messages")
        .accessibilityLabel("Show all queued messages")
    }

    private var collapseButton: some View {
        Button { isExpanded = false } label: {
            Label("Show less", systemImage: "chevron.up")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(minHeight: MokunControlSize.compactIcon)
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func rowView(_ row: ComposerQueueRowPresentation) -> some View {
        let isEditing = model.editingId == row.id
        HStack(spacing: 8) {
            if labelsRow, !isEditing { rowLabel }
            if isEditing {
                editField
            } else {
                rowText(row)
                Spacer(minLength: 8)
            }
            if isEditing {
                MokunToolbarButton(
                    systemImage: "checkmark",
                    help: "Save queued message (Return)"
                ) {
                    run { await model.commitEdit(client: apiService) }
                }
            } else {
                if row.isSteering {
                    waitingBadge
                } else {
                    steerButton(row)
                }
                if row.canEdit, let item = queue.first(where: { $0.id == row.id }) {
                    MokunToolbarButton(
                        systemImage: MokunSymbol.edit,
                        help: "Edit queued message"
                    ) {
                        model.beginEdit(item, client: apiService)
                    }
                }
            }
            MokunToolbarButton(
                systemImage: "xmark",
                help: "Remove queued message"
            ) {
                run { await model.remove(row.id, client: apiService) }
            }
        }
    }

    private func steerButton(_ row: ComposerQueueRowPresentation) -> some View {
        Button {
            run { await model.steer(row.id, client: apiService) }
        } label: {
            if iconOnlySteer {
                Label("Send now", systemImage: "bolt").labelStyle(.iconOnly)
            } else {
                Label("Send now", systemImage: "bolt")
                    .labelStyle(.titleAndIcon)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
        .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
        .disabled(!row.canSteer)
        .opacity(row.canSteer ? 1 : 0.45)
        .help(row.steerHelp)
        .accessibilityHint(row.steerHelp)
    }

    private var rowLabel: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "clock", pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
            Text("Queued")
                .font(MokunType.chrome(MokunType.label, weight: .bold))
                .foregroundStyle(MokunTheme.ink)
        }
        .fixedSize()
        .accessibilityElement(children: .combine)
    }

    private func rowText(_ row: ComposerQueueRowPresentation) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 8) {
                Text(row.displayText)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(row.isSteering ? MokunTheme.inkSecondary : MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                if row.attachmentCount > 0 {
                    HStack(spacing: 4) {
                        Image(systemName: "paperclip")
                            .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                            .accessibilityHidden(true)
                        Text("\(row.attachmentCount)")
                            .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    }
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .help("\(row.attachmentCount) attachments")
                }
            }
            if let blocked = row.steerBlockedReason {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                        .accessibilityHidden(true)
                    Text(blocked)
                        .font(MokunType.chrome(MokunType.caption))
                        .lineLimit(2)
                        .truncationMode(.tail)
                }
                .foregroundStyle(MokunTheme.warning)
                .help(blocked)
            }
        }
        .help(row.displayText)
        .onTapGesture(count: 2) {
            if row.canEdit, let item = queue.first(where: { $0.id == row.id }) {
                model.beginEdit(item, client: apiService)
            }
        }
    }

    private var editField: some View {
        @Bindable var model = model
        return TextField("Queued message", text: $model.editDraft, selection: $editSelection)
            .textFieldStyle(.plain)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .padding(.horizontal, 8)
            .frame(minHeight: ComposerQueueMetrics.controlHeight)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .fill(MokunTheme.panelBackground)
            )
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .stroke(MokunTheme.borderSoft, lineWidth: 1)
            )
            .onSubmit {
                run { await self.model.commitEdit(client: apiService) }
            }
            .onExitCommand { self.model.cancelEdit() }
            .focused($editFocused)
            .mokunFocusOnAppear { editFocused = true }
            .onChange(of: editFocused) { _, focused in
                guard focused else { return }
                // A field selects its text when it takes the keyboard; the next key would replace the message.
                Task { @MainActor in
                    editSelection = TextSelection(insertionPoint: self.model.editDraft.endIndex)
                }
            }
            .help("Return to save, Esc to cancel")
    }

    private var waitingBadge: some View {
        HStack(spacing: 6) {
            MokunSpinner(size: .mini)
            if !iconOnlySteer {
                Text("Runs after this step")
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: ComposerQueueMetrics.controlHeight)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(MokunTheme.accent.opacity(MokunOpacity.tint))
        )
        .help("Received. Mokun reads it when the current step is done.")
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Received. Mokun reads it when the current step is done.")
    }

    /// Runs one queue action; a returned message is shown as an error toast.
    private func run(_ action: @escaping @MainActor () async -> String?) {
        Task { @MainActor in
            if let message = await action() {
                appState.showToast(message, isError: true)
            }
        }
    }
}

/// One queue row: 40 pt tall, 8 pt inset, a soft fill on hover
/// (`MokunMotion.quick`) — Tauri `.cx-hover-row`.
private struct ComposerQueueHoverRow<Content: View>: View {
    @ViewBuilder let content: () -> Content

    @State private var isHovered = false

    var body: some View {
        content()
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: ComposerQueueMetrics.rowHeight, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(MokunTheme.panelMuted.opacity(isHovered ? 0.75 : 0))
            )
            .contentShape(Rectangle())
            .onHover { hovering in
                withAnimation(MokunMotion.quick) { isHovered = hovering }
            }
            .accessibilityElement(children: .contain)
    }
}

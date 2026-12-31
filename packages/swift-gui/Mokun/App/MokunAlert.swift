// MokunAlert.swift
// Themed replacement for SwiftUI `.alert` / `.confirmationDialog`.
//
// The system alert is the one surface that still looked like a different
// app after the menus moved to `MokunMenu`. `.mokunAlert` keeps the SwiftUI
// signature — title, `isPresented`, optional `presenting`, `actions` with
// `Button(role:)`, `message` — so a call site only changes its name. The
// card: title, message, a field if the actions carry one, and the buttons
// trailing with Cancel first; Escape cancels, Return runs the default.
//
// An alert with a destructive button names the action it confirms
// (`action:`, `contracts/destructive-actions.json`): the table of what asks
// first is shared with the Tauri client, and MokunDestructiveActionsContractTests
// fails a destructive alert without one.

import SwiftUI

/// The irreversible actions this client confirms (`contracts/destructive-actions.json`).
enum MokunDestructiveAction: String, CaseIterable, Sendable {
    case sessionDelete = "session.delete"
    case sessionWorktreeDiscard = "session.worktree.discard"
    case projectDelete = "project.delete"
    case designFolderDelete = "design.folder.delete"
    case designProjectDelete = "design.project.delete"
    case designChatDelete = "design.chat.delete"
    case designSystemRemove = "design.system.remove"
    case agentDelete = "agent.delete"
    case agentEditsDiscard = "agent.edits.discard"
    case libraryRemove = "library.remove"
    case explorerDelete = "explorer.delete"
    case editorDiscard = "editor.discard"
    case editorReload = "editor.reload"
    case editorConflict = "editor.conflict"
    case changesDiscard = "changes.discard"
    case commitUndo = "commit.undo"
    case browserSignOut = "browser.signOut"
    case mcpServerDelete = "mcp.server.delete"
    case memoryDelete = "memory.delete"
    case memoryClearAll = "memory.clearAll"
    case importUndo = "import.undo"
    case knowledgeIndexDelete = "knowledge.index.delete"
    case skillDelete = "skill.delete"
    case skillHookApprovalRevoke = "skill.hookApproval.revoke"
    case settingsReset = "settings.reset"
    case settingsImport = "settings.import"
    case backupReplace = "backup.replace"
    case messageRestore = "message.restore"
    case providerRemove = "provider.remove"
    case localModelDelete = "localModel.delete"
}

extension View {
    func mokunAlert<Actions: View, Message: View>(
        _ title: LocalizedStringResource,
        action: MokunDestructiveAction? = nil,
        isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic,
        @ViewBuilder actions: @escaping () -> Actions,
        @ViewBuilder message: @escaping () -> Message
    ) -> some View {
        mokunSheet(isPresented: isPresented) {
            MokunAlertCard(title: title, action: action, dismiss: { isPresented.wrappedValue = false }) {
                actions()
            } message: {
                message()
            }
        }
    }

    func mokunAlert<Actions: View>(
        _ title: LocalizedStringResource,
        action: MokunDestructiveAction? = nil,
        isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic,
        @ViewBuilder actions: @escaping () -> Actions
    ) -> some View {
        mokunAlert(title, action: action, isPresented: isPresented, actions: actions, message: { EmptyView() })
    }

    func mokunAlert<T, Actions: View, Message: View>(
        _ title: LocalizedStringResource,
        action: MokunDestructiveAction? = nil,
        isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic,
        presenting data: T?,
        @ViewBuilder actions: @escaping (T) -> Actions,
        @ViewBuilder message: @escaping (T) -> Message
    ) -> some View {
        mokunSheet(isPresented: Binding(
            get: { isPresented.wrappedValue && data != nil },
            set: { isPresented.wrappedValue = $0 }
        )) {
            if let data {
                MokunAlertCard(title: title, action: action, dismiss: { isPresented.wrappedValue = false }) {
                    actions(data)
                } message: {
                    message(data)
                }
            }
        }
    }

    func mokunAlert<T, Actions: View>(
        _ title: LocalizedStringResource,
        action: MokunDestructiveAction? = nil,
        isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic,
        presenting data: T?,
        @ViewBuilder actions: @escaping (T) -> Actions
    ) -> some View {
        mokunAlert(title, action: action, isPresented: isPresented, presenting: data, actions: actions, message: { _ in EmptyView() })
    }
}

// MARK: - Card

struct MokunAlertCard<Actions: View, Message: View>: View {
    let title: LocalizedStringResource
    var action: MokunDestructiveAction?
    let dismiss: @MainActor @Sendable () -> Void
    @ViewBuilder let actions: () -> Actions
    @ViewBuilder let message: () -> Message

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title)
                .mokunText(.heading)
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
            message()
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            MokunAlertActionsLayout(spacing: 8) {
                actions()
            }
            .padding(.top, 8)
            .buttonStyle(MokunAlertButtonStyle(dismiss: dismiss))
            .mokunActionRow()
            .textFieldStyle(.roundedBorder)
            .controlSize(.large)
        }
        .padding(24)
        .frame(width: 420, alignment: .leading)
        .background(MokunTheme.panelBackground)
        .backgroundPreferenceValue(MokunAlertDefaultAction.self) { run in
            if let run {
                Button("", action: run).keyboardShortcut(.defaultAction).mokunShortcutCarrier()
            }
        }
        .onExitCommand(perform: dismiss)
        .modifier(DestructiveActionIdentifier(action: action))
    }
}

/// Names a confirm card by its contract action; a card without one sets no identifier.
private struct DestructiveActionIdentifier: ViewModifier {
    let action: MokunDestructiveAction?

    func body(content: Content) -> some View {
        if let action {
            content.accessibilityIdentifier(action.rawValue)
        } else {
            content
        }
    }
}

// MARK: - Buttons

private enum MokunAlertButtonRank: LayoutValueKey {
    /// nil = content (a field); 1 = cancel; 2 = action.
    static let defaultValue: Int? = nil
}

/// Every action renders as a Mokun button by role: cancel secondary,
/// destructive in danger, the rest the primary apricot. Running one closes
/// the card after its action ran (`MokunAlertAction.perform`); only a
/// non-destructive action answers Return, so Return never deletes.
private struct MokunAlertButtonStyle: PrimitiveButtonStyle {
    let dismiss: @MainActor @Sendable () -> Void

    func makeBody(configuration: Configuration) -> some View {
        let isCancel = configuration.role == .cancel
        let isDestructive = configuration.role == .destructive
        let run: @MainActor @Sendable () -> Void = { MokunAlertAction.perform(configuration.trigger, then: dismiss) }
        return Button(action: run) {
            configuration.label
                .lineLimit(1)
        }
        .modifier(MokunAlertButtonLook(isCancel: isCancel, isDestructive: isDestructive))
        .modifier(MokunAlertReturnKey(isDefault: !isCancel && !isDestructive, run: run))
        .layoutValue(key: MokunAlertButtonRank.self, value: isCancel ? 1 : 2)
    }
}

/// The action runs before the card closes: the `isPresented` binding's setter
/// clears the state the action reads, so closing first turns it into a no-op.
enum MokunAlertAction {
    static func perform(_ action: () -> Void, then dismiss: () -> Void) {
        action()
        dismiss()
    }
}

/// The action Return runs, reported by its button to the card: a keyboard shortcut set inside a
/// `PrimitiveButtonStyle` is never registered, so the card holds it.
private struct MokunAlertDefaultAction: PreferenceKey {
    static let defaultValue: (@MainActor @Sendable () -> Void)? = nil

    static func reduce(value: inout Value, nextValue: () -> Value) {
        value = value ?? nextValue()
    }
}

private struct MokunAlertReturnKey: ViewModifier {
    let isDefault: Bool
    let run: @MainActor @Sendable () -> Void
    @Environment(\.isEnabled) private var isEnabled

    func body(content: Content) -> some View {
        content.preference(key: MokunAlertDefaultAction.self, value: isDefault && isEnabled ? run : nil)
    }
}

private struct MokunAlertButtonLook: ViewModifier {
    let isCancel: Bool
    let isDestructive: Bool

    func body(content: Content) -> some View {
        if isCancel {
            content.buttonStyle(MokunSecondaryButtonStyle())
        } else if isDestructive {
            content.buttonStyle(MokunDangerButtonStyle())
        } else {
            content.buttonStyle(MokunPrimaryButtonStyle())
        }
    }
}

/// Filled danger button for destructive confirmations (white on danger).
struct MokunDangerButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.mokunActionRow) private var isActionRow

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(MokunType.chrome(MokunType.label, weight: .semibold))
            .foregroundStyle(Color.white.opacity(isEnabled ? 1 : 0.72))
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 16)
            .frame(minHeight: mokunButtonHeight(actionRow: isActionRow))
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .fill(MokunTheme.danger.opacity(isEnabled ? (configuration.isPressed ? 0.82 : 1) : 0.4))
            )
            .focusEffectDisabled()
    }
}

// MARK: - Layout

/// Fields full width on top; buttons in one trailing row, Cancel first —
/// whatever order the call site wrote them in.
private struct MokunAlertActionsLayout: Layout {
    var spacing: CGFloat

    private func split(_ subviews: Subviews) -> (content: [LayoutSubview], buttons: [LayoutSubview]) {
        let content = subviews.filter { $0[MokunAlertButtonRank.self] == nil }
        let buttons = subviews
            .filter { $0[MokunAlertButtonRank.self] != nil }
            .sorted { ($0[MokunAlertButtonRank.self] ?? 0) < ($1[MokunAlertButtonRank.self] ?? 0) }
        return (content, buttons)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 372
        let (content, buttons) = split(subviews)
        var height: CGFloat = 0
        for view in content {
            height += view.sizeThatFits(ProposedViewSize(width: width, height: nil)).height + spacing
        }
        let row = buttons.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
        return CGSize(width: width, height: height + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let (content, buttons) = split(subviews)
        var y = bounds.minY
        for view in content {
            let size = view.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            view.place(at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: size.height))
            y += size.height + spacing
        }
        let sizes = buttons.map { $0.sizeThatFits(.unspecified) }
        let total = sizes.reduce(0) { $0 + $1.width } + spacing * CGFloat(max(0, sizes.count - 1))
        var x = bounds.maxX - total
        for (view, size) in zip(buttons, sizes) {
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
        }
    }
}

// Chat/ComposerDock.swift
// The one place for everything that waits on the user, the top section of the
// composer card above its field, a hairline between: an approval, the agent's question, queued follow-ups,
// notices (errors, offline) and, least urgent, the todo plan. The most urgent
// section is open; the others are tabs in the header (`ComposerDockSelection`).
// The dock never takes more than its share of the window and scrolls inside.

import MokunGUIKit
import SwiftUI

extension EnvironmentValues {
    /// Another surface of the chat (the transcript find card) owns Esc right
    /// now; the dock's Deny / Cancel keep their buttons but give up the key.
    @Entry var chatEscapeClaimed = false
}

struct ComposerDock: View {
    let permission: PendingPermission?
    let userInput: PendingUserInput?
    let queue: [ComposerQueueItem]
    let queueModel: ComposerQueueViewModel
    let notices: [ComposerDockNotice]
    /// A start page has no chat, so no plan.
    let showsPlan: Bool
    /// Signature of the finished plan the user already moved past (`ComposerPlanVisibility`).
    let dismissedPlan: String?
    /// Return / A / Esc act on the dock only while the draft is empty.
    let armsKeys: Bool
    let onAllow: () -> Void
    let onAllowAlways: (PermissionAlwaysOption) -> Void
    let onAllowAlwaysPath: (String) -> Void
    let onAllowAlwaysRule: (String) -> Void
    let onAllowAlwaysMode: (String) -> Void
    let onDeny: () -> Void
    let onSubmitAnswer: (UserInputSubmission, UserInputMove?) -> Void
    let onBackAnswer: () -> Void
    let onCancelAnswer: () -> Void
    let onDismissNotice: (ComposerDockNotice) -> Void

    @Environment(\.composerWindowHeight) private var windowHeight
    @Environment(MokunAPIService.self) private var apiService
    @State private var pinned: ComposerDockKind?
    @State private var noticesExpanded = false
    @State private var planExpanded = false
    /// Height of the open section; the dock scrolls once it passes its cap.
    @State private var sectionHeight: CGFloat = 0

    private var queueRows: [ComposerQueueRowPresentation] { queueModel.rows(for: queue) }

    private var present: Set<ComposerDockKind> {
        var kinds: Set<ComposerDockKind> = []
        if permission != nil { kinds.insert(.permission) }
        if userInput != nil { kinds.insert(.question) }
        if !queueRows.isEmpty { kinds.insert(.queue) }
        if !notices.isEmpty { kinds.insert(.notices) }
        let facts = apiService.transcriptFacts
        if showsPlan, ComposerPlanVisibility.isShown(
            todoCount: facts.todoCount,
            planLooksUnsynced: facts.planLooksUnsynced,
            signature: facts.planSignature,
            dismissed: dismissedPlan
        ) { kinds.insert(.plan) }
        return kinds
    }

    var body: some View {
        // The container stays when the dock is empty so `onChange` keeps
        // reconciling the queue's optimistic marks as items leave.
        VStack(spacing: 0) {
            if let open = ComposerDockSelection.expanded(present: present, pinned: pinned) {
                dock(open: open)
                    .transition(.opacity.combined(with: .offset(y: 6)))
            }
        }
        .onChange(of: queue) { _, newQueue in queueModel.reconcile(with: newQueue) }
        .onChange(of: present) { old, new in
            pinned = ComposerDockSelection.reconcilePin(pinned: pinned, previous: old, current: new)
            announceArrivals(new.subtracting(old))
        }
        .animation(MokunMotion.standard, value: present)
    }

    private func dock(open: ComposerDockKind) -> some View {
        let tabs = ComposerDockSelection.tabs(present: present, expanded: open)
        let cap = ComposerLayoutBudget.dockMaxHeight(windowHeight: windowHeight)
        return VStack(alignment: .leading, spacing: 10) {
            if open == .plan {
                // The plan's line is its own header; tabs of what waits stand beside it.
                HStack(spacing: 8) {
                    ComposerPlanLine(expanded: $planExpanded)
                    ForEach(tabs, id: \.self) { tab(for: $0) }
                }
            } else if !queueLeadsItsRow(open: open, tabs: tabs), open != .notices || !tabs.isEmpty {
                header(open: open, tabs: tabs)
            }
            if open != .plan || planExpanded {
                ScrollView(.vertical) {
                    section(open)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { sectionHeight = $0 }
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(height: sectionHeight > 0 ? min(sectionHeight, cap) : nil)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .overlay(alignment: .bottom) { MokunDivider(strength: .hairline) }
        .accessibilityElement(children: .contain)
    }

    /// One queued message with nothing else waiting is a single row: its label stands in the row, not above it.
    private func queueLeadsItsRow(open: ComposerDockKind, tabs: [ComposerDockKind]) -> Bool {
        open == .queue && tabs.isEmpty && queueRows.count == 1
    }

    /// VoiceOver hears a request that needs an answer the moment it docks.
    private func announceArrivals(_ arrived: Set<ComposerDockKind>) {
        if arrived.contains(.permission) {
            AccessibilityNotification.Announcement(String(localized: "Approval needed")).post()
        } else if arrived.contains(.question) {
            AccessibilityNotification.Announcement(String(localized: "Mokun asks a question")).post()
        }
    }

    // MARK: Header

    private func header(open: ComposerDockKind, tabs: [ComposerDockKind]) -> some View {
        HStack(spacing: 8) {
            title(open)
            Spacer(minLength: 8)
            ForEach(tabs, id: \.self) { tab(for: $0) }
        }
    }

    @ViewBuilder
    private func title(_ kind: ComposerDockKind) -> some View {
        switch kind {
        case .permission:
            if let permission {
                titleRow(
                    icon: PermissionInlineCopy.headerIcon(for: permission),
                    text: PermissionInlineCopy.title(for: permission),
                    meta: PermissionInlineCopy.subtitle(for: permission)
                )
            }
        case .question:
            titleRow(
                icon: "questionmark.bubble.fill",
                // A questionnaire's "‹ 2/3 ›" sits in the bar beside its question, where its arrows act.
                text: String(localized: "Mokun asks"),
                meta: nil
            )
        case .queue:
            titleRow(
                icon: "clock",
                iconTint: MokunTheme.inkMuted,
                text: queueRows.count == 1 ? String(localized: "Queued") : String(localized: "Queued · \(queueRows.count)"),
                // A message taken into the running turn does not wait for its end.
                meta: queueRows.contains(where: \.isSteering) ? nil : String(localized: "sends when this turn finishes")
            )
        case .notices:
            titleRow(icon: "exclamationmark.circle.fill", text: String(localized: "Needs attention"), meta: nil)
        case .plan:
            EmptyView()
        }
    }

    private func titleRow(icon: String, iconTint: Color = MokunTheme.accent, text: String, meta: String?) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            MokunSymbolImage(name: icon, pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(iconTint)
            // A narrow chat column puts the reason below the title; neither is cut.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 8) { titleTexts(text, meta: meta) }
                    .lineLimit(1)
                VStack(alignment: .leading, spacing: 2) { titleTexts(text, meta: meta) }
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func titleTexts(_ text: String, meta: String?) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.label, weight: .bold))
            .foregroundStyle(MokunTheme.ink)
        if let meta {
            Text(meta)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    @ViewBuilder
    private func tab(for kind: ComposerDockKind) -> some View {
        if kind == .plan {
            ComposerPlanTab { pinned = .plan }
        } else {
            Button { pinned = kind } label: {
                ComposerDockTabLabel(icon: tabIcon(kind), text: tabLabel(kind), isAlert: kind == .notices)
            }
            .buttonStyle(.plain)
            .help(tabLabel(kind))
            .accessibilityLabel(tabLabel(kind))
        }
    }

    private func tabIcon(_ kind: ComposerDockKind) -> String {
        switch kind {
        case .permission: return "lock.shield"
        case .question: return "questionmark.bubble"
        case .queue: return "clock"
        case .notices: return "exclamationmark.triangle"
        case .plan: return "checklist"
        }
    }

    private func tabLabel(_ kind: ComposerDockKind) -> String {
        switch kind {
        case .permission: return String(localized: "Approval")
        case .question: return String(localized: "Question")
        case .queue: return String(localized: "Queued \(queueRows.count)")
        case .notices: return "\(notices.count)"
        case .plan: return String(localized: "Tasks")
        }
    }

    // MARK: Sections

    @ViewBuilder
    private func section(_ kind: ComposerDockKind) -> some View {
        switch kind {
        case .permission:
            if let permission {
                PermissionInlineBar(
                    permission: permission,
                    armsKeys: armsKeys,
                    onAllow: onAllow,
                    onAllowAlways: onAllowAlways,
                    onAllowAlwaysPath: onAllowAlwaysPath,
                    onAllowAlwaysRule: onAllowAlwaysRule,
                    onAllowAlwaysMode: onAllowAlwaysMode,
                    onDeny: onDeny
                )
            }
        case .question:
            if let userInput {
                ComposerUserInputBar(
                    request: userInput, armsKeys: armsKeys, onSubmit: onSubmitAnswer, onBack: onBackAnswer,
                    onCancel: onCancelAnswer)
            }
        case .queue:
            let tabs = ComposerDockSelection.tabs(present: present, expanded: .queue)
            ComposerDockQueue(queue: queue, model: queueModel, labelsRow: queueLeadsItsRow(open: .queue, tabs: tabs))
        case .notices:
            noticeRows
        case .plan:
            ComposerPlanRows()
        }
    }

    private var noticeRows: some View {
        let shown = noticesExpanded ? notices : Array(notices.prefix(1))
        return VStack(alignment: .leading, spacing: 6) {
            ForEach(shown) { notice in noticeRow(notice, extra: notice.id == notices.first?.id ? notices.count - 1 : 0) }
        }
    }

    private func noticeRow(_ notice: ComposerDockNotice, extra: Int) -> some View {
        HStack(spacing: 8) {
            Image(systemName: notice.systemImage)
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(notice.source == .offline ? MokunTheme.warning : MokunTheme.danger)
                .accessibilityHidden(true)
            Text(notice.message)
                .font(MokunType.chrome(MokunType.label))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            if extra > 0 {
                Button { noticesExpanded.toggle() } label: {
                    Text(noticesExpanded ? "−" : "+\(extra)")
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .padding(.horizontal, 8)
                        .frame(height: MokunControlSize.miniIcon)
                        .background(Capsule(style: .continuous).fill(MokunTheme.panelBackground))
                        .overlay(Capsule(style: .continuous).strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
                        .clipShape(Capsule(style: .continuous))
                }
                .buttonStyle(.plain)
                .help(noticesExpanded ? String(localized: "Show fewer") : String(localized: "Show all"))
            }
            if notice.isDismissible {
                Button { onDismissNotice(notice) } label: {
                    Image(systemName: "xmark")
                        .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                        .contentShape(Rectangle())
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help("Dismiss")
                .accessibilityLabel("Dismiss")
            }
        }
        .frame(minHeight: MokunControlSize.row)
    }
}

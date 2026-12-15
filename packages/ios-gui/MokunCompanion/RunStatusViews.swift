import MokunGUIKit
import SwiftUI
import UIKit

// Run status on the phone: why the last turn failed/stopped, the session todo
// list, and the context meter. Rules live in MokunGUIKit (shared with the
// Mac); this file is layout only.

extension CompanionState {
    var terminalNotice: GenerationNoticePresentation? {
        GenerationNoticePresentation(
            phase: generationPhase,
            notice: generationNotice,
            generating: generating == true
        )
    }

    /// Continue is offered exactly when the runtime says so and no run is live.
    var canContinue: Bool {
        generating != true && canResumeGeneration == true
    }

    var contextUsage: ContextUsagePresentation? {
        ContextUsagePresentation(
            usedTokens: contextTokens,
            limitTokens: maxContextTokens,
            windowSource: contextWindowSource,
            usageLevel: contextUsageLevel
        )
    }

    var todoProgress: TodoProgressPresentation? {
        guard let todos, !todos.isEmpty else { return nil }
        return TodoProgressPresentation(statuses: todos.map(\.status), isGenerating: generating == true)
    }
}

// MARK: - Failure / stopped notice

/// Transcript-tail card for a failed or stopped turn (the Mac shows the same
/// runtime notice in its live status row).
struct GenerationNoticeCard: View {
    let notice: GenerationNoticePresentation
    var proseSize: CGFloat = 17
    @State private var expanded = false

    private var tint: Color {
        notice.kind == .failed ? CompanionTheme.danger : CompanionTheme.inkSecondary
    }

    var body: some View {
        HStack(alignment: .top, spacing: CompanionSpace.s10) {
            Image(systemName: notice.kind == .failed ? "exclamationmark.circle" : "stop.circle")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                .foregroundStyle(tint)
                .padding(.top, CompanionSpace.s1)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                Text(notice.title)
                    .companionFont(CompanionTheme.chrome(max(13, proseSize - 3), weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                if let detail = notice.detail {
                    Text(detail)
                        .companionFont(CompanionTheme.chrome(max(12, proseSize - 4)))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .lineLimit(expanded ? nil : 3)
                        .textSelection(.enabled)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(CompanionSpace.s12)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                .fill(tint.opacity(CompanionOpacity.hoverFill))
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                        .stroke(tint.opacity(0.25), lineWidth: 1)
                )
        )
        .contentShape(Rectangle())
        .onTapGesture {
            guard notice.detail != nil else { return }
            withAnimation(.easeInOut(duration: 0.2)) { expanded.toggle() }
        }
        .contextMenu {
            Button {
                UIPasteboard.general.string = [notice.title, notice.detail].compactMap { $0 }.joined(separator: ": ")
            } label: {
                Label("Copy", systemImage: "doc.on.doc")
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(notice.detail != nil ? .isButton : [])
    }
}

// MARK: - Continue

/// Continue pill under a stopped, failed or interrupted turn. Disabled from
/// the tap until the runtime answers, so a second tap cannot send twice.
struct ContinueGenerationButton: View {
    let proseSize: CGFloat
    let onContinue: () async -> Void
    @State private var isContinuing = false

    var body: some View {
        Button {
            guard !isContinuing else { return }
            isContinuing = true
            Haptics.send()
            Task {
                await onContinue()
                isContinuing = false
            }
        } label: {
            HStack(spacing: CompanionSpace.s6) {
                if isContinuing {
                    ProgressView().controlSize(.mini)
                } else {
                    Image(systemName: "play.fill")
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .bold))
                }
                Text(isContinuing ? String(localized: "Continuing…") : String(localized: "Continue"))
                    .companionFont(CompanionTheme.chrome(max(13, proseSize - 3), weight: .semibold))
            }
            .foregroundStyle(CompanionTheme.accent)
            .padding(.horizontal, CompanionSpace.s14)
            .padding(.vertical, CompanionSpace.s8)
            .background(CompanionTheme.accent.opacity(0.09), in: Capsule())
            .overlay(Capsule().stroke(CompanionTheme.accent.opacity(0.22), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(isContinuing)
        .accessibilityIdentifier("continue-generation")
    }
}

#Preview("Continue") {
    VStack(alignment: .leading, spacing: CompanionSpace.s12) {
        ContinueGenerationButton(proseSize: 17) {}
        ContinueGenerationButton(proseSize: 17) { try? await Task.sleep(for: .seconds(60)) }
    }
    .padding()
}

// MARK: - Status strip above the composer

/// One thin row: task progress, skills in play, and the context ring. Hidden when there is nothing to
/// show. It lives at the top of the chat info Overview, where the plan itself is listed.
struct RunStatusStrip: View {
    let state: CompanionState

    static func isVisible(for state: CompanionState) -> Bool {
        folderIndexText(state.folderIndexProgress) != nil
            || state.todoProgress != nil
            || !(state.activeSkills ?? []).isEmpty
            || (state.contextUsage?.usedTokens ?? 0) > 0
    }

    private var hasChips: Bool {
        state.todoProgress != nil || Self.folderIndexText(state.folderIndexProgress) != nil
            || !(state.activeSkills ?? []).isEmpty
    }

    /// The chips in a row when there are any, then the context window as a labelled row: a lone ring with no
    /// words beside it read as an empty field.
    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s10) {
            if hasChips { chips }
            if let usage = state.contextUsage, usage.usedTokens > 0 { contextRow(usage) }
        }
        .padding(CompanionSpace.s14)
    }

    private var chips: some View {
        HStack(spacing: CompanionSpace.s8) {
            if let progress = state.todoProgress {
                chip(
                    icon: progress.allDone ? "checkmark.circle.fill" : "checklist",
                    text: String(localized: "Tasks \(progress.progressLabel)"),
                    tint: progress.allDone ? CompanionTheme.success : CompanionTheme.inkSecondary
                )
                .accessibilityLabel("Tasks, \(progress.completedCount) of \(progress.totalCount) done")
            }
            if let folder = Self.folderIndexText(state.folderIndexProgress) {
                // Read-only: the Mac owns pause / details; the phone shows the runtime's scalar.
                chip(icon: folder.icon, text: folder.text, tint: folder.warning ? CompanionTheme.warning : CompanionTheme.inkSecondary)
                    .accessibilityLabel(folder.accessibility)
            }
            if let skills = state.activeSkills, !skills.isEmpty {
                chip(
                    icon: "text.book.closed",
                    text: skills.count == 1 ? skills[0].name : String(localized: "\(skills.count) skills"),
                    tint: CompanionTheme.inkSecondary
                )
                .accessibilityLabel("Active skills: \(skills.map(\.name).joined(separator: ", "))")
            }
            Spacer(minLength: CompanionSpace.s0)
        }
    }

    private func contextRow(_ usage: ContextUsagePresentation) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            HStack(spacing: CompanionSpace.s10) {
                ContextRing(usage: usage)
                    .frame(width: CompanionIconSize.large, height: CompanionIconSize.large)
                Text("Context window")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                    .foregroundStyle(CompanionTheme.ink)
                Spacer(minLength: CompanionSpace.s8)
                Text("\(usage.compactLabel) tokens · \(usage.percent)%")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .monospacedDigit()
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
            if usage.windowAssumed {
                Text(ContextUsagePresentation.assumedWindowNote)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// Working-folder index chip copy — shown while preparing, paused or failed; nil when idle / ready.
    static func folderIndexText(_ progress: CompanionFolderIndexProgress?) -> (icon: String, text: String, accessibility: String, warning: Bool)? {
        guard let progress else { return nil }
        let searchable = progress.searchableFiles.formatted()
        let total = progress.totalFiles.formatted()
        switch progress.stage {
        case "scanning", "extracting", "embedding":
            let eta = progress.etaSeconds.flatMap { seconds -> String? in
                guard seconds >= 60 else { return nil }
                let minutes = Int((Double(seconds) / 60).rounded())
                return " · " + String(localized: "~\(minutes) min")
            } ?? ""
            return (
                "folder",
                String(localized: "Folder \(searchable) of \(total)") + eta,
                String(localized: "Preparing folder, \(searchable) of \(total) files searchable"),
                false
            )
        case "paused":
            return (
                "pause.circle",
                String(localized: "Folder paused · \(searchable) of \(total)"),
                String(localized: "Folder preparation paused, \(searchable) of \(total) files searchable"),
                false
            )
        case "error":
            return (
                "exclamationmark.triangle",
                String(localized: "Folder: some files unreadable"),
                String(localized: "Some folder files could not be read"),
                true
            )
        default:
            return nil
        }
    }

    private func chip(icon: String, text: String, tint: Color) -> some View {
        HStack(spacing: CompanionSpace.s4) {
            Image(systemName: icon).companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
            Text(text)
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                .monospacedDigit()
                .lineLimit(1)
                .truncationMode(.tail)
        }
        .foregroundStyle(tint)
        .padding(.horizontal, CompanionSpace.s8)
        .padding(.vertical, CompanionSpace.s4)
        .background(Capsule().fill(CompanionTheme.panelBackground))
        .overlay(Capsule().stroke(CompanionTheme.borderSoft, lineWidth: 1))
    }
}

struct ContextRing: View {
    let usage: ContextUsagePresentation

    private var color: Color {
        switch usage.level {
        case .critical: return CompanionTheme.danger
        // A guessed limit: the same warning tint as the folder chip.
        case _ where usage.windowAssumed: return CompanionTheme.warning
        case .elevated: return CompanionTheme.warning
        case .normal: return CompanionTheme.success
        }
    }

    var body: some View {
        ZStack {
            Circle().stroke(color.opacity(0.22), lineWidth: 3)
            Circle()
                .trim(from: 0, to: usage.fraction)
                .stroke(color, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
    }
}

// MARK: - Todo list sheet

struct TodoRow: View {
    let content: String
    let status: String

    private var settled: Bool { status == "completed" || status == "cancelled" }

    /// Done = a small success check, running = a spinner, open (or dropped) = an empty circle.
    @ViewBuilder
    private var glyph: some View {
        switch status {
        case "in_progress":
            ProgressView().controlSize(.mini).tint(CompanionTheme.inkMuted)
        case "completed":
            Image(systemName: "checkmark.circle.fill")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.control))
                .foregroundStyle(CompanionTheme.success)
        default:
            Circle().strokeBorder(CompanionTheme.inkMuted.opacity(CompanionOpacity.dimmed), lineWidth: 1.5)
                .padding(CompanionSpace.s1)
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: CompanionSpace.s10) {
            glyph
                .frame(width: CompanionIconSize.control, height: CompanionIconSize.control)
                .padding(.top, CompanionSpace.s2)
                .accessibilityHidden(true)
            Text(content)
                .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                .foregroundStyle(settled ? CompanionTheme.inkMuted : CompanionTheme.ink)
                .strikethrough(settled, color: CompanionTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, CompanionSpace.s2)
        .accessibilityElement(children: .combine)
        .accessibilityValue(status.replacingOccurrences(of: "_", with: " "))
    }
}

#Preview("Continue, accessibility3") {
    VStack(alignment: .leading, spacing: CompanionSpace.s12) {
        ContinueGenerationButton(proseSize: 17) {}
        SentAttachmentChips(chips: [
            MessageAttachmentChip(id: "a", name: "quarterly-report-final-v2.pdf", iconName: "doc"),
            MessageAttachmentChip(id: "b", name: "photo.png", iconName: "photo")
        ])
        MermaidToggleChip(title: "Show source", systemImage: "chevron.left.forwardslash.chevron.right") {}
    }
    .padding()
    .dynamicTypeSize(.accessibility3)
}

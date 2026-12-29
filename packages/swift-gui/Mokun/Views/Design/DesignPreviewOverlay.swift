import MokunGUIKit
import SwiftUI

/// Layers over the page area: the History banner, the "New version ready"
/// chip, the Comment-mode form and the design's board. The page panel is docked beside the page
/// (`DesignPagePanel`); empty space passes clicks to the page.
struct DesignPreviewOverlay: View {
    let project: ChatProject

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        ZStack(alignment: .topLeading) {
            VStack(spacing: 8) {
                if store.versions.isViewingEarlier {
                    DesignHistoryBanner(versions: store.versions)
                } else if store.isDrafting && store.preview.paint.hasPainted {
                    DesignDraftingSlot()
                } else if store.newVersionPageId != nil {
                    DesignNewVersionChip()
                }
                Spacer(minLength: 0)
            }
            .padding(.top, 12)
            .frame(maxWidth: .infinity)
            DesignCommentPickCard()
            if store.isBoardOpen {
                DesignBoardView(project: project)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// Before the first page has painted: the drawing desk from the moment the brief is sent (the live turn, or
/// streamed source) until the page is on screen — once shown it stays, even where the turn has ended —
/// else a page skeleton while a known page loads, else what to do next. The board, when open, lies over all of it.
struct DesignPreviewPlaceholder: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var staged = false

    var body: some View {
        let phase = DesignGeneratingPhase(state: apiService.liveState)
        let creating = phase.isRunning || store.draftSource != nil || store.pendingBrief(for: store.openProjectId) != nil
        Group {
            if staged || creating {
                DesignGeneratingStage(caption: phase.label, startedAt: phase.startedAt, source: store.draftSource, kind: pageKind, progress: phase.stage)
                    .onAppear { staged = true }
            } else if store.selectedPage != nil {
                DesignPageSkeleton()
            } else {
                MokunEmptyState(
                    systemImage: "rectangle.on.rectangle.angled",
                    title: "No page yet",
                    text: "Describe what to design in the chat. The page appears here while it is written."
                )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// The design's chosen type; under Auto, the medium of the page once it has one.
    private var pageKind: DesignGeneratingSketch.PageKind {
        let chosen = DesignGeneratingSketch.PageKind(outputType: store.openProject(in: chatProjects.projects)?.design?.outputType)
        return chosen == .unknown ? DesignGeneratingSketch.PageKind(outputType: store.selectedPage?.medium) : chosen
    }
}

/// What the live turn is doing, read from the runtime's presentation
/// (`AgentState.liveTurnPresentation`, T5 — never synthesized here).
struct DesignGeneratingPhase: Equatable {
    let isRunning: Bool
    /// The running step's live activity, else its title.
    let label: String?
    /// When the request that runs was sent (the live turn's start restarts when the turn is split).
    let startedAt: Date?
    /// The step of the design being made, while the turn runs and the runtime says one.
    let stage: DesignStagePresentation?

    init(state: AgentState?) {
        isRunning = state?.generating == true
        stage = isRunning ? state?.liveTurnPresentation?.designStage : nil
        let sent = state?.messages.last { $0.isUser && $0.audience != .control }?.createdAt
        startedAt = isRunning ? (sent ?? state?.liveTurnPresentation?.startedAt).map { Date(timeIntervalSince1970: $0 / 1000) } : nil
        guard isRunning, let steps = state?.liveTurnPresentation?.steps, !steps.isEmpty else {
            label = nil
            return
        }
        let step = steps.last { $0.phase == .running } ?? steps.last
        let activity = step?.activity?.trimmingCharacters(in: .whitespacesAndNewlines)
        label = activity?.isEmpty == false ? activity : step?.title
    }
}

/// A page-shaped skeleton while a known page loads.
struct DesignPageSkeleton: View {
    var body: some View {
        MokunPageSkeleton(caption: .verbatim(String(localized: "Loading the page")))
    }
}

/// "Viewing an earlier version · Restore · Back to current" (bug 5): stays up
/// after the History panel closes, until the user leaves the version. The
/// Design preview and the chat Canvas share it.
struct DesignHistoryBanner: View {
    let versions: DesignVersionsStore

    var body: some View {
        DesignOverlayPill {
            MokunSymbolImage(name: "clock.arrow.circlepath", pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(MokunTheme.inkSecondary)
            Text(versions.shown.map { String(localized: "Earlier version · before \($0.label)") } ?? String(localized: "Earlier version"))
                .font(MokunType.chrome(MokunType.label, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
            if let shown = versions.shown {
                Button(versions.isRestoring ? String(localized: "Restoring…") : String(localized: "Restore")) {
                    Task { await versions.restore(shown) }
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                .disabled(versions.isRestoring)
            }
            Button("Back to current") { versions.showCurrent() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
        }
    }
}

/// The drafting badge, unless the design's steps stand above the page and say it.
private struct DesignDraftingSlot: View {
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if DesignGeneratingPhase(state: apiService.liveState).stage == nil { DesignDraftingBadge() }
    }
}

/// "Drafting…": the preview shows the page as the model is still writing it.
struct DesignDraftingBadge: View {
    var body: some View {
        DesignOverlayPill {
            MokunSpinner(size: .mini)
            Text("Drafting…")
                .font(MokunType.chrome(MokunType.label, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .padding(.trailing, 6)
        }
        .accessibilityLabel("Drafting")
    }
}

/// "New version ready — View": a newer page arrived while the user looks at an older one.
struct DesignNewVersionChip: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(DesignCompareModel.self) private var compare

    var body: some View {
        let page = store.allPages.first { $0.id == store.newVersionPageId }
        DesignOverlayPill {
            Circle().fill(MokunTheme.accent).frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
            Text(page.map { String(localized: "New version ready · \($0.label)") } ?? String(localized: "New version ready"))
                .font(MokunType.chrome(MokunType.label, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
            Button("View") { store.viewNewVersion() }
                .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
            if let page, store.shownPage != nil {
                Button("Compare") { compare.open(with: page.id, store: store) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
            MokunToolbarButton(systemImage: "xmark", help: "Stay on this page", size: MokunControlSize.miniIcon) {
                store.newVersionPageId = nil
            }
        }
    }
}

/// A floating pill over the page (banner, chip).
struct DesignOverlayPill<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        let shape = Capsule(style: .continuous)
        HStack(spacing: 8, content: content)
            .padding(.leading, 12)
            .padding(.trailing, 6)
            .padding(.vertical, 4)
            .background(MokunTheme.panelBackground, in: shape)
            .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
            .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: 4)
            .padding(.horizontal, 16)
            .accessibilityElement(children: .contain)
    }
}

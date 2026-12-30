import SwiftUI
import MokunGUIKit

struct TurnToolStepExpandedContent: View {
    let step: TurnStepSnapshot
    let message: StoreMessage?
    let expandKind: TurnToolExpandKind
    var bodiesDeferred: Bool = false
    var onNeedHeavyBodies: (() -> Void)? = nil

    var body: some View {
        Group {
            switch expandKind {
            case .none:
                EmptyView()
            case .thinking(let full):
                if step.isInFlight {
                    // Live body: the same bounded, paragraph-snapped window as the lone live thought.
                    TurnThinkingExpandedDetailPublic(
                        reasoning: LiveThoughtViewport.window(of: full) ?? full,
                        isLive: true
                    )
                    .liveThoughtViewport()
                } else {
                    TurnThinkingExpandedDetailPublic(reasoning: full)
                }
            case .diff, .detail:
                TurnToolStepDetailPublic(
                    step: step,
                    message: message,
                    expandKind: expandKind,
                    bodiesDeferred: bodiesDeferred,
                    onNeedHeavyBodies: onNeedHeavyBodies
                )
            }
        }
    }
}

struct TurnToolStepDetailPublic: View {
    let step: TurnStepSnapshot
    let message: StoreMessage?
    var expandKind: TurnToolExpandKind = .none
    var bodiesDeferred: Bool = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.chatToolDensity) private var density
    @Environment(\.chatTranscriptHydrator) private var transcriptHydrator
    @State private var hydratedText: String? = nil
    @State private var hydratedDiff: String? = nil
    @State private var hydratedOutput: String? = nil
    @State private var hydratedFailure: String? = nil
    @State private var wantsFullOutput = false
    @State private var hydratingText = false
    @State private var fetchTask: Task<Void, Never>?
    @State private var hydrateFailed = false
    @State private var parsedDiffPreviews: [ToolDiffPreviewData] = []
    @State private var parsedDiffPreviewKey: TurnToolDiffPreviewCacheKey?

    private var isFailed: Bool {
        step.phase == .failed || message?.isError == true
    }

    private var effectiveMessageText: String {
        hydratedText ?? message?.text ?? ""
    }

    private var effectiveDiff: String? {
        if let hydratedDiff, !hydratedDiff.isEmpty { return hydratedDiff }
        if let stepDiff = step.diff, !stepDiff.isEmpty { return stepDiff }
        if let presentationDiff = message?.presentation?.diff, !presentationDiff.isEmpty {
            return presentationDiff
        }
        return nil
    }

    private var detail: StepDetail? {
        if case .detail(let detail) = expandKind { return detail }
        return nil
    }

    private var isWriteDiffStep: Bool {
        // The flag also marks write-icon tools that change no file (ask, workplan); only a step with
        // changed lines has a diff to hydrate.
        step.countsInDiff == true && (step.additions ?? 0) + (step.deletions ?? 0) > 0
    }

    private var needsHeavyBodies: Bool {
        guard message != nil else { return false }
        switch expandKind {
        case .detail:
            return detail?.failureTruncated == true && hydratedFailure == nil
        case .diff:
            // Write diffs live on presentation.diff / step.diff — light wire strips them.
            return (message?.textDeferred == true && hydratedText == nil)
                || (isWriteDiffStep && effectiveDiff == nil)
        case .none, .thinking:
            return false
        }
    }

    private func triggerHeavyHydrateIfNeeded() {
        if bodiesDeferred { onNeedHeavyBodies?() }
        if needsHeavyBodies { fetchFullBodies() }
    }

    /// Compact density drops the rich preview bodies and falls through to the
    /// text summary — the tool trace stays, the payload does not.
    private var diffPreviews: [ToolDiffPreviewData] {
        guard diffPreviewIsEligible, parsedDiffPreviewKey == diffPreviewCacheKey else { return [] }
        return parsedDiffPreviews
    }

    private var diffPreviewIsEligible: Bool {
        guard case .diff = expandKind else { return false }
        return density.showsInlinePreviews && (message != nil || effectiveDiff != nil) && !isFailed
    }

    private var diffPreviewCacheKey: TurnToolDiffPreviewCacheKey {
        TurnToolDiffPreviewCacheKey(
            stepID: step.id,
            messageID: message?.id,
            toolName: step.toolName ?? message?.toolName,
            text: effectiveMessageText,
            structuredDiff: effectiveDiff,
            isEligible: diffPreviewIsEligible
        )
    }

    private var isPreparingDiffPreview: Bool {
        diffPreviewIsEligible && parsedDiffPreviewKey != diffPreviewCacheKey
    }

    private func refreshDiffPreview(for key: TurnToolDiffPreviewCacheKey) {
        guard parsedDiffPreviewKey != key else { return }
        parsedDiffPreviewKey = key
        parsedDiffPreviews = key.previews
    }

    private func fetchFullBodies() {
        guard !hydratingText else { return }
        guard let message,
              let sessionId = transcriptHydrator.sessionId,
              !sessionId.isEmpty,
              let fetch = transcriptHydrator.fetchMessageDetails else {
            hydrateFailed = true
            return
        }
        hydrateFailed = false
        hydratingText = true
        fetchTask = Task { @MainActor in
            let full = await fetch(sessionId, message.id)
            guard !Task.isCancelled else { return }
            hydratingText = false
            guard let full else {
                hydrateFailed = true
                return
            }
            if let text = full.text { hydratedText = text }
            if let diff = full.diff { hydratedDiff = diff }
            if let output = full.output { hydratedOutput = output }
            if let failure = full.failure { hydratedFailure = failure }
            hydrateFailed = needsHeavyBodies || (wantsFullOutput && hydratedOutput == nil)
        }
    }

    private func showAllOutput() {
        wantsFullOutput = true
        fetchFullBodies()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let detail {
                TurnStepDetailBody(
                    detail: detail,
                    fullOutput: hydratedOutput,
                    fullFailure: hydratedFailure,
                    isLoadingFull: hydratingText,
                    onShowAll: showAllOutput
                )
            } else if !diffPreviews.isEmpty {
                // The row already names a single file; several each need their own header.
                ForEach(diffPreviews) { preview in
                    ToolDiffPreview(preview: preview, showsChromeHeader: diffPreviews.count > 1, truncatesLongLines: true)
                }
            } else if hydratingText, isWriteDiffStep {
                loadingLine(String(localized: "Loading diff…"))
            } else if isPreparingDiffPreview {
                loadingLine(String(localized: "Preparing diff…"))
            }

            if hydratingText, needsHeavyBodies, !isWriteDiffStep {
                loadingLine(String(localized: "Loading details…"))
            } else if hydrateFailed, !hydratingText {
                HStack(spacing: 8) {
                    Text("Details could not be loaded.")
                    Button("Retry") { fetchFullBodies() }
                        .buttonStyle(.plain)
                        .foregroundStyle(MokunTheme.accent)
                }
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.railInk)
            }
        }
        .padding(.top, 2)
        .onAppear {
            refreshDiffPreview(for: diffPreviewCacheKey)
            triggerHeavyHydrateIfNeeded()
        }
        .onChange(of: diffPreviewCacheKey) { _, key in
            refreshDiffPreview(for: key)
        }
        .onDisappear {
            fetchTask?.cancel()
            fetchTask = nil
            hydratingText = false
        }
    }

    private func loadingLine(_ title: String) -> some View {
        HStack(spacing: 8) {
            MokunSpinner()
            Text(title)
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.railInk)
        }
        .padding(.vertical, 4)
    }
}

struct TurnToolDiffPreviewCacheKey: Equatable {
    let stepID: String
    let messageID: String?
    let toolName: String?
    let text: String
    let structuredDiff: String?
    let isEligible: Bool

    /// One preview per changed file; none where the row shows no diff.
    var previews: [ToolDiffPreviewData] {
        guard isEligible else { return [] }
        return ToolDiffPreviewData.parseAll(toolName: toolName, text: text, structuredDiff: structuredDiff)
    }
}

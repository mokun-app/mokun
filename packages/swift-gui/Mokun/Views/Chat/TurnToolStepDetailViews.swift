import SwiftUI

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
            case .diff, .web, .detail:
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
    @State private var parsedDiffPreview: ToolDiffPreviewData?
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
        // The write icon also marks tools that change no file (ask, workplan); only a step with
        // changed lines has a diff to hydrate.
        ToolDiffPreviewData.isDiffStatTool(step.toolName ?? message?.toolName)
            || (step.icon == .write && ((step.additions ?? 0) + (step.deletions ?? 0)) > 0)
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
        case .web, .none, .thinking:
            return false
        }
    }

    private func triggerHeavyHydrateIfNeeded() {
        if bodiesDeferred { onNeedHeavyBodies?() }
        if needsHeavyBodies { fetchFullBodies() }
    }

    /// Compact density drops the rich preview bodies and falls through to the
    /// text summary — the tool trace stays, the payload does not.
    private var diffPreview: ToolDiffPreviewData? {
        guard diffPreviewIsEligible else { return nil }
        guard parsedDiffPreviewKey == diffPreviewCacheKey else { return nil }
        return parsedDiffPreview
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
        guard key.isEligible else {
            parsedDiffPreview = nil
            return
        }
        parsedDiffPreview = ToolDiffPreviewData.parse(
            toolName: key.toolName,
            text: key.text,
            structuredDiff: key.structuredDiff
        )
    }

    private var webPreview: ToolWebPreviewData? {
        guard case .web = expandKind else { return nil }
        guard density.showsInlinePreviews, !isFailed else { return nil }
        return resolveToolResearchPreview(step: step, message: message)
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
            } else if let diffPreview {
                ToolDiffPreview(preview: diffPreview, showsChromeHeader: false)
            } else if hydratingText, isWriteDiffStep {
                loadingLine(String(localized: "Loading diff…"))
            } else if isPreparingDiffPreview {
                loadingLine(String(localized: "Preparing diff…"))
            } else if let webPreview {
                ToolWebPreview(preview: webPreview, showsChromeHeader: false)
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
}

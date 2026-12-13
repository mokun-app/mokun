import SwiftUI
import MokunGUIKit

enum TurnLiveStatusPlacement {
    case inline
    case bottom
}

private struct TurnLiveStatusPlacementKey: EnvironmentKey {
    static let defaultValue: TurnLiveStatusPlacement = .inline
}

extension EnvironmentValues {
    var turnLiveStatusPlacement: TurnLiveStatusPlacement {
        get { self[TurnLiveStatusPlacementKey.self] }
        set { self[TurnLiveStatusPlacementKey.self] = newValue }
    }
}

/// Unified turn container — the single owner of a live turn's visual stack.
///
/// Cursor-parity ordering, one owner, no split across sibling subtrees:
///   1. segmented rail (completed tools + thinking; in-flight tools stay out)
///   2. the live streaming answer (`liveStreamingSlot`), injected by ChatView
///   3. live activity below the answer — every running tool is its own row, and the
///      pulse covers only states without one. Running thinking streams inline.
///
/// Finished turns may arrive with `bodiesDeferred` (Turn-Fidelity Plane light
/// projection). Expand triggers a single `fetchTurnDetails` hydrate so the
/// open path stays light without losing Thinking/Diff detail.
struct ConversationTurnChrome<Slot: View, Content: View>: View {
    let stepCount: Int
    let summary: String
    let isLive: Bool
    var steps: [TurnStepSnapshot] = []
    /// The runtime's step groups for `steps`.
    var groups: [TurnGroup] = []
    var liveStatus: ChatGenerationStatusKind? = nil
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    /// Live reasoning overlay — passed in so finished chrome never reads AgentState.
    var streamingReasoning: String? = nil
    /// Session + turn identity for heavy-body hydrate. Live rails bypass the
    /// finished-turn cache so a mid-run fetch cannot pin a partial episode list.
    var sessionId: String? = nil
    var turnId: String? = nil
    var bodiesDeferred: Bool = false
    var hydrateBypassesCache: Bool = false
    /// The in-progress answer stream — lives inside the rail so the pulse can sit
    /// below it without hopping into a sibling view. Built here, only while the
    /// turn is live; an empty builder when nothing streams.
    let liveStreamingSlot: () -> Slot
    let content: () -> Content
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.chatTranscriptHydrator) private var transcriptHydrator
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @State private var hydratedSteps: [TurnStepSnapshot]? = nil
    /// The rail `hydratedSteps` was fetched against (`turnRailSignature`).
    @State private var hydratedSignature: String? = nil
    @State private var hydratingHeavy = false
    @State private var heavyTask: Task<Void, Never>?
    @State private var heavyHydrateFailed = false

    init(
        stepCount: Int,
        summary: String,
        isLive: Bool,
        steps: [TurnStepSnapshot] = [],
        groups: [TurnGroup] = [],
        liveStatus: ChatGenerationStatusKind? = nil,
        mode: MokunSurfaceMode = .code,
        submitTopic: SubmitTopic? = nil,
        streamingReasoning: String? = nil,
        sessionId: String? = nil,
        turnId: String? = nil,
        bodiesDeferred: Bool = false,
        hydrateBypassesCache: Bool = false,
        @ViewBuilder liveStreamingSlot: @escaping () -> Slot = { EmptyView() },
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.stepCount = stepCount
        self.summary = summary
        self.isLive = isLive
        self.steps = steps
        self.groups = groups
        self.liveStatus = liveStatus
        self.mode = mode
        self.submitTopic = submitTopic
        self.streamingReasoning = streamingReasoning
        self.sessionId = sessionId
        self.turnId = turnId
        self.bodiesDeferred = bodiesDeferred
        self.hydrateBypassesCache = hydrateBypassesCache
        self.liveStreamingSlot = liveStreamingSlot
        self.content = content
    }

    /// Computed once per body — every step list below derives from it.
    /// Outline rows (chapters, side tasks) are drawn by the timeline, never as steps.
    private var effectiveSteps: [TurnStepSnapshot] {
        let merged = hydratedSteps.map { mergeHydratedTurnSteps(light: steps, heavy: $0) } ?? steps
        return merged.filter { !toolMessageIndex.isOutlineStep($0) }
    }
    private func displaySteps(from effectiveSteps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
        guard isLive else { return effectiveSteps }
        // In-flight thinking stays in the list: dropping it changes the first-step id of a
        // group and remounts the live rail.
        return overlayLiveStreamingReasoning(
            effectiveSteps,
            streamingReasoning: streamingReasoning
        )
    }
    private var railSignature: String { turnRailSignature(steps) }

    /// A turn keeps growing while it runs: a snapshot fetched mid-run holds the partial text of
    /// a thought that has since finished, so it only counts for the rail it was fetched against.
    private var needsHeavyHydrate: Bool {
        bodiesDeferred && (hydratedSteps == nil || hydratedSignature != railSignature)
    }

    /// Trail pulse below streaming text. See `resolveTurnChromeLiveStatus`.
    private func effectiveLiveStatus(for displaySteps: [TurnStepSnapshot]) -> ChatGenerationStatusKind? {
        resolveTurnChromeLiveStatus(isLive: isLive, steps: displaySteps, fallback: liveStatus)
    }

    /// Running tools leave the rail (`RailDisplay` settles them) and paint here, so a step
    /// is never on the rail twice; it moves into the rail when it finishes.
    private func livePulses(in steps: [TurnStepSnapshot]) -> [RailDisplayPulse<TurnStepSnapshot>] {
        isLive ? RailDisplay.pulses(steps) : []
    }

    private func ensureHeavyBodies() {
        guard needsHeavyHydrate, !hydratingHeavy else { return }
        guard let resolvedSessionId = sessionId ?? transcriptHydrator.sessionId,
              let turnId,
              !resolvedSessionId.isEmpty, !turnId.isEmpty,
              let fetch = transcriptHydrator.fetchTurnDetails else {
            heavyHydrateFailed = true
            return
        }
        hydratingHeavy = true
        heavyHydrateFailed = false
        let fetchedSignature = railSignature
        heavyTask = Task { @MainActor in
            let full = await fetch(resolvedSessionId, turnId, hydrateBypassesCache)
            // A reused view (other turn or session) or a gone row drops the late answer.
            guard !Task.isCancelled else { return }
            hydratingHeavy = false
            if let full, !full.steps.isEmpty {
                hydratedSteps = mergeHydratedTurnSteps(light: steps, heavy: full.steps)
                hydratedSignature = fetchedSignature
                // The rail moved on while the fetch ran: fetch again for the settled one.
                if needsHeavyHydrate { ensureHeavyBodies() }
            } else {
                heavyHydrateFailed = true
            }
        }
    }

    private func resetHeavyHydration(clearSteps: Bool) {
        heavyTask?.cancel()
        heavyTask = nil
        if clearSteps {
            hydratedSteps = nil
            hydratedSignature = nil
        }
        hydratingHeavy = false
        heavyHydrateFailed = false
    }

    var body: some View {
        let effective = effectiveSteps
        let display = displaySteps(from: effective)
        let status = effectiveLiveStatus(for: display)
        let pulses = livePulses(in: display)
        VStack(alignment: .leading, spacing: 8) {
            if !effective.isEmpty {
                TurnSegmentedTimeline(
                    steps: display,
                    groups: groups,
                    mode: mode,
                    submitTopic: submitTopic,
                    isLive: isLive,
                    // A refetch for a rail that moved on keeps the bodies on screen and runs
                    // quietly; only the first fetch shows rows and status as loading.
                    bodiesDeferred: needsHeavyHydrate && hydratedSteps == nil,
                    onNeedHeavyBodies: ensureHeavyBodies
                )
                .equatable()
                if needsHeavyHydrate && ((hydratingHeavy && hydratedSteps == nil) || heavyHydrateFailed) {
                    heavyBodyHydrateStatus
                }
            } else if !isLive, !summary.isEmpty, steps.isEmpty {
                // No structured steps — keep a muted one-line turn summary.
                Text(summary)
                    .font(MokunType.chatUi(fontSize))
                    .foregroundStyle(MokunTheme.railInk)
                    .padding(.leading, ChatGutter.rowHorizontal)
                    .padding(.trailing, 10)
            }

            content()

            if isLive {
                liveStreamingSlot()
            }

            ForEach(pulses) { pulse in
                TurnCursorStepLine(
                    step: pulse.step,
                    mode: mode,
                    submitTopic: submitTopic,
                    thoughts: pulse.thoughts
                )
                .padding(.leading, ChatGutter.rowHorizontal)
                .padding(.trailing, 10)
                .transition(.opacity)
            }

            if let status {
                TurnLiveActivityStatusRow(
                    status: status,
                    mode: mode,
                    submitTopic: submitTopic
                )
                .padding(.leading, ChatGutter.rowHorizontal)
                .padding(.trailing, 10)
                .transition(.opacity)
            }
        }
        .closesLiveThoughtWindowWithoutAnimation(
            streamingThoughtId(isLiveTrailingGroup: isLive, steps: display)
        )
        .animation(MokunMotion.standard, value: isLive)
        .closesPulseWithoutAnimation(status != nil)
        // A pulse hands over to its rail row by a plain cross-fade: the pulse leaves in `quick` as the row enters.
        .animation(MokunMotion.quick, value: TurnRailKey(count: pulses.count, last: pulses.last?.id))
        .environment(\.turnLiveStatusPlacement, isLive ? .bottom : .inline)
        .onChange(of: turnId) { _, new in
            guard let new, !new.isEmpty else { return }
            resetHeavyHydration(clearSteps: true)
        }
        .onChange(of: railSignature) { _, _ in
            // Only once the user asked for bodies (a row was opened): keep them current.
            if hydratedSteps != nil, needsHeavyHydrate { ensureHeavyBodies() }
        }
        .onChange(of: sessionId) { _, new in
            guard let new, !new.isEmpty else { return }
            resetHeavyHydration(clearSteps: true)
        }
        .onDisappear { resetHeavyHydration(clearSteps: false) }
    }

    @ViewBuilder
    private var heavyBodyHydrateStatus: some View {
        HStack(spacing: 8) {
            if hydratingHeavy {
                MokunSpinner()
                Text("Loading turn details…")
            } else {
                Text("Turn details could not be loaded.")
                Button("Retry") { ensureHeavyBodies() }
                    .buttonStyle(.plain)
                    .foregroundStyle(MokunTheme.accent)
            }
        }
        .font(MokunType.chatCaption(fontSize))
        .foregroundStyle(MokunTheme.railInk)
        .padding(.leading, ChatGutter.rowHorizontal)
    }
}

/// Cursor/Claude-style `+12 −4` chips next to edited files.
struct DiffStatBadges: View {
    let additions: Int
    let deletions: Int
    /// Chrome placements (the git strip) pass their own font; chat rows follow the chat size.
    var font: Font? = nil
    @Environment(\.chatFontSize) private var fontSize

    private var showsAnything: Bool { additions > 0 || deletions > 0 }
    private var resolvedFont: Font { font ?? MokunType.chatUi(fontSize) }

    var body: some View {
        if showsAnything {
            HStack(spacing: 4) {
                if additions > 0 {
                    Text("+" + additions.formatted())
                        .font(resolvedFont)
                        .foregroundStyle(MokunTheme.success.opacity(MokunOpacity.nearSolid))
                }
                if deletions > 0 {
                    Text("−" + deletions.formatted())
                        .font(resolvedFont)
                        .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                }
            }
            .monospacedDigit()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibilityLabel)
        }
    }

    private var accessibilityLabel: String {
        var parts: [String] = []
        if additions > 0 { parts.append(String(localized: "\(additions) added")) }
        if deletions > 0 { parts.append(String(localized: "\(deletions) removed")) }
        return parts.joined(separator: ", ")
    }
}

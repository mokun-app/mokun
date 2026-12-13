import MokunGUIKit
import SwiftUI

private enum TalkModeMetrics {
    static let beingSize: CGFloat = 180
    /// The being once the answer is long enough to need the room.
    static let compactBeingSize: CGFloat = 110
    /// An answer this long (Latin-equivalent) is read as lyrics, with the being made smaller.
    static let longAnswerLength = 120
    /// The being's frame as a multiple of the orb: its apricot glow reaches about half an orb below it.
    static let beingRoom: CGFloat = 1.5
    static let progressWidth: CGFloat = 200
}

/// Talk mode's stage: the being, what it is doing, the person's last words and the answer as it is
/// spoken. The runtime owns the phase (`CompanionState.talk`); the conversation itself lands in the
/// chat as normal messages.
struct TalkModeView: View {
    @ObservedObject var talk: TalkModeController
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var speech: CompanionSpeech
    let sessionId: String

    private var state: CompanionState? { api.state.sessionId == sessionId ? api.state : nil }

    /// The Mac's state of this very session: the snapshot of an earlier session never shows.
    private var runtime: CompanionTalkState? {
        guard talk.stage == .running, let current = state?.talk, current.active, current.streamId == talk.streamId else { return nil }
        return current
    }

    /// Nothing of this session's state yet: the being claims no phase it cannot know.
    private var phase: TalkBeingPhase { runtime?.beingPhase ?? .idle }

    /// An approval or a question waits in the chat: the run is not stuck, it waits for the person.
    private var awaitsAnswer: Bool {
        state?.pendingPermission != nil || state?.pendingUserInput != nil
    }

    var body: some View {
        VStack(spacing: CompanionSpace.s0) {
            if !hasAnswer { Spacer(minLength: CompanionSpace.s0) }
            TalkBeing(phase: phase, size: beingSize, levelSource: levelSource)
                .frame(width: beingSize * TalkModeMetrics.beingRoom, height: beingSize * TalkModeMetrics.beingRoom)
                .animation(CompanionMotion.standard, value: isCompact)
            phaseCaption
                .padding(.bottom, CompanionSpace.s16)
            captions
            if !hasAnswer { Spacer(minLength: CompanionSpace.s0) }
        }
        .padding(.horizontal, CompanionSpace.s24)
        .padding(.bottom, CompanionSpace.s16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onChange(of: phase) { old, new in announce(from: old, to: new) }
    }

    /// VoiceOver hears each phase, and what was said on the hand-over to the answer; partial results stay silent.
    private func announce(from old: TalkBeingPhase, to new: TalkBeingPhase) {
        var text = phaseLabel
        if old == .listening, new == .thinking, let words = runtime?.lastUserText, !words.isEmpty {
            text = String(localized: "You said: \(words)") + " " + text
        }
        AccessibilityNotification.Announcement(text).post()
    }

    // MARK: Stage

    /// One line that cross-fades when the phase changes; its height is fixed so the outgoing and the
    /// incoming label never push the stage around.
    private var phaseCaption: some View {
        ZStack {
            Text(phaseLabel)
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                .foregroundStyle(phase == .listening || phase == .interrupted ? CompanionTheme.accent : CompanionTheme.inkMuted)
                .id(phaseLabel)
                .transition(.opacity)
        }
        .frame(height: CompanionSpace.s20)
        .animation(CompanionMotion.quick, value: phaseLabel)
        .accessibilityHidden(true)
    }

    private var captions: some View {
        VStack(spacing: CompanionSpace.s12) {
            if !userWords.isEmpty {
                Text(userWords)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .lineLimit(2)
                    .transition(.opacity)
            }
            if hasAnswer {
                TalkLyricsView(paragraphs: paragraphs, span: currentSpan, settled: settled)
                    .transition(.opacity)
            } else if let welcome = welcomeLine {
                Text(welcome)
                    .companionFont(CompanionTheme.chrome(CompanionType.heading))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .transition(.opacity)
            }
            if let progress = progress { progressBar(progress) }
            if let status = runtime?.status, !status.isEmpty { statusChip(status) }
            notes
        }
        .multilineTextAlignment(.center)
        .frame(maxHeight: hasAnswer ? .infinity : nil)
        .animation(CompanionMotion.standard, value: userWords.isEmpty)
        .animation(CompanionMotion.standard, value: hasAnswer)
        .animation(CompanionMotion.standard, value: runtime?.status)
    }

    private func statusChip(_ status: String) -> some View {
        let icon = PresentationIcon(rawValue: runtime?.statusIcon ?? "") ?? .tool
        return HStack(spacing: CompanionSpace.s6) {
            Image(systemName: presentationSymbolName(icon))
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                .accessibilityHidden(true)
            Text(status).lineLimit(1)
        }
        .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
        .foregroundStyle(CompanionTheme.inkSecondary)
        .padding(.horizontal, CompanionSpace.s12)
        .frame(height: CompanionSpace.s28)
        .background(Capsule(style: .continuous).fill(CompanionTheme.panelMuted))
        .transition(.opacity)
    }

    /// Standing facts of the session (a queued text, no echo cancellation) read as quiet captions;
    /// only a text that did not go through is a warning.
    @ViewBuilder
    private var notes: some View {
        if talk.answerQueued {
            TalkNote(symbol: "clock", text: String(localized: "Your last words wait for the answer."), isWarning: false)
        }
        if let notice = talk.notice {
            TalkNote(symbol: talk.submitNoticeActive ? "exclamationmark.triangle" : "info.circle", text: notice, isWarning: talk.submitNoticeActive)
        }
    }

    /// The voice or recognition model being prepared: a determinate bar once the size is known.
    private var progress: TalkProgress? {
        if let activity = speech.models.activity {
            return TalkProgress(fraction: activity.isChecking ? nil : activity.fraction)
        }
        return talk.modelPreparation.map { TalkProgress(fraction: $0.fraction) }
    }

    @ViewBuilder
    private func progressBar(_ progress: TalkProgress) -> some View {
        Group {
            if let fraction = progress.fraction {
                ProgressView(value: fraction)
                    .tint(CompanionTheme.accent)
                    .frame(width: TalkModeMetrics.progressWidth)
                    .accessibilityValue(fraction.formatted(.percent.precision(.fractionLength(0))))
            } else {
                ProgressView()
            }
        }
        .transition(.opacity)
    }

    // MARK: Facts

    private var phaseLabel: String {
        switch phase {
        case .idle: idleLabel
        case .listening: String(localized: "Listening")
        case .thinking: awaitsAnswer ? String(localized: "Waiting for your answer") : String(localized: "Thinking it over")
        case .speaking: String(localized: "Speaking")
        case .interrupted: String(localized: "Interrupted · listening")
        }
    }

    private var idleLabel: String {
        if talk.modelPreparation != nil || speech.models.activity != nil { return String(localized: "Preparing the speech model…") }
        return talk.stage == .starting ? String(localized: "Starting…") : String(localized: "Connecting…")
    }

    private var userWords: String {
        if phase == .listening || phase == .interrupted, !talk.liveText.isEmpty { return talk.liveText }
        return runtime?.lastUserText ?? ""
    }

    /// The answer being spoken: the live text of the current stretch, else the last answer of this session.
    private var assistantText: String {
        guard let state, let runtime else { return "" }
        if let live = state.streamingText, !live.isEmpty { return live }
        if phase == .thinking { return "" }
        let spoken = state.messages?.last { $0.role == "assistant" && $0.talk?.startedAt == runtime.startedAt && !($0.text ?? "").isEmpty }
        return spoken?.text ?? ""
    }

    private var welcomeLine: String? {
        guard runtime != nil, runtime?.lastUserText == nil, assistantText.isEmpty else { return nil }
        return String(localized: "I'm here. Just start talking.")
    }

    private var paragraphs: [TalkCaptions.Paragraph] { TalkCaptions.paragraphs(of: assistantText) }
    private var hasAnswer: Bool { !paragraphs.isEmpty }

    /// The turn is over: all of it has been said.
    private var settled: Bool { phase == .listening || phase == .interrupted }

    private var currentSpan: Range<Int>? {
        settled ? nil : TalkCaptions.currentSpan(text: assistantText, boundaries: talk.chunkBoundaries, heardEnd: talk.heardEnd)
    }

    private var isCompact: Bool { TalkTurnPolicy.latinEquivalentLength(assistantText) > TalkModeMetrics.longAnswerLength }
    private var beingSize: CGFloat { isCompact ? TalkModeMetrics.compactBeingSize : TalkModeMetrics.beingSize }

    /// What the being reads while it draws: the answer's loudness, else the microphone's.
    private var levelSource: () -> Double? {
        let phase = phase
        let talk = talk
        return { phase == .speaking ? Double(talk.player?.level.value ?? 0) : Double(talk.micLevel.value) }
    }
}

private struct TalkProgress {
    let fraction: Double?
}

/// A standing fact of the session as a quiet caption; a warning only when something failed.
private struct TalkNote: View {
    let symbol: String
    let text: String
    let isWarning: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s6) {
            Image(systemName: symbol)
                .accessibilityHidden(true)
            Text(text)
        }
        .companionFont(CompanionTheme.chrome(CompanionType.caption))
        .foregroundStyle(isWarning ? CompanionTheme.warning : CompanionTheme.inkMuted)
        .multilineTextAlignment(.center)
        .transition(.opacity)
    }
}

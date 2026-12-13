// Chat/TalkModeView.swift
// Talk mode replaces the transcript while a spoken conversation runs: the being, what it is doing,
// the user's last words and the answer as it is spoken. The controls sit where the composer does
// (`TalkDock`). The runtime owns the phase (`AgentState.talk`); the conversation itself lands in the
// chat as normal messages.

import MokunGUIKit
import SwiftUI

private enum TalkModeMetrics {
    static let beingSize: CGFloat = 210
    /// The being once the answer is long enough to need the room.
    static let compactBeingSize: CGFloat = 120
    /// An answer this long (Latin-equivalent) is read as lyrics, with the being made smaller.
    static let longAnswerLength = 140
    /// The being's frame as a multiple of the orb: its apricot glow reaches about half an orb below it.
    static let beingRoom: CGFloat = 1.5
    static let lyricFade: CGFloat = 0.12
    static let jumpButton: CGFloat = 36
    static let textWidth: CGFloat = 640
    static let progressWidth: CGFloat = 220
}

struct TalkModeView: View {
    let talk: TalkModeController
    let state: AgentState?
    /// An approval or a question waits in the dock: the run is not stuck, it waits for the user.
    let awaitsAnswer: Bool

    /// The runtime's state of this very session: the snapshot of an earlier session never shows.
    private var runtime: TalkState? {
        guard talk.stage == .running, let current = state?.talk, current.streamId == talk.streamId else { return nil }
        return current
    }

    /// Nothing of this session's runtime state yet: the being claims no phase it cannot know.
    private var phase: TalkBeingPhase {
        guard talk.stage == .running, let raw = runtime?.phase else { return .idle }
        return TalkBeingPhase(rawValue: raw) ?? .idle
    }

    var body: some View {
        stage
            .frame(maxWidth: MokunTheme.composerMaxWidth)
            .windowAxisCentered()
            .padding(.horizontal, 24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .onChange(of: phase) { old, new in announce(from: old, to: new) }
    }

    /// VoiceOver hears each phase, and what was said on the hand-over to the answer; partial
    /// results stay silent.
    private func announce(from old: TalkBeingPhase, to new: TalkBeingPhase) {
        var text = phaseLabel
        if old == .listening, new == .thinking, let words = runtime?.lastUserText, !words.isEmpty {
            text = String(localized: "You said: \(words)") + " " + text
        }
        AccessibilityNotification.Announcement(text).post()
    }

    // MARK: Stage

    private var stage: some View {
        VStack(spacing: 0) {
            if !hasAnswer { Spacer(minLength: 0) }
            TalkBeingLayerView(phase: phase, size: beingSize, levelSource: levelSource)
                .frame(width: beingSize * TalkModeMetrics.beingRoom, height: beingSize * TalkModeMetrics.beingRoom)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(phaseLabel)
                .animation(MokunMotion.send, value: isCompact)
            phaseCaption
                .padding(.bottom, 20)
            captions
            if !hasAnswer { Spacer(minLength: 0) }
        }
        .padding(.top, 8)
        .padding(.bottom, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// One line that cross-fades with a small rise when the phase changes; its height is fixed so the
    /// outgoing and the incoming label never push the stage around.
    private var phaseCaption: some View {
        ZStack {
            Text(phaseLabel)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(phase == .listening || phase == .interrupted ? MokunTheme.accent : MokunTheme.inkMuted)
                .accessibilityHidden(true)
                .id(phaseLabel)
                .transition(.mokunAppear)
        }
        .frame(height: MokunControlSize.miniIcon)
        .animation(MokunMotion.fadeStep, value: phaseLabel)
    }

    private var captions: some View {
        VStack(spacing: 14) {
            if !userWords.isEmpty {
                Text(userWords)
                    .font(MokunType.chrome(MokunType.sectionTitle))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(2)
                    .transition(.mokunAppear)
            }
            if hasAnswer {
                TalkLyricsView(paragraphs: paragraphs, span: currentSpan, settled: settled)
                    .transition(.mokunAppear)
            } else if let welcome = welcomeLine {
                Text(welcome)
                    .font(MokunType.chrome(MokunType.heading))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .transition(.mokunAppear)
            }
            if let preparation = talk.modelPreparation { modelProgress(preparation) }
            if let status = runtime?.status, !status.isEmpty {
                MokunChip(systemImage: presentationSymbolName(statusIcon)) { Text(status).lineLimit(1) }
                    .transition(.mokunAppear)
            }
            notes
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: TalkModeMetrics.textWidth, maxHeight: hasAnswer ? .infinity : nil)
        .animation(MokunMotion.standard, value: userWords.isEmpty)
        .animation(MokunMotion.standard, value: hasAnswer)
        .animation(MokunMotion.standard, value: runtime?.status)
    }

    /// Standing facts of the session (no echo cancellation, a queued text) read as quiet captions;
    /// only a text that did not go through is a warning.
    @ViewBuilder
    private var notes: some View {
        if talk.answerQueued {
            TalkNote(symbol: "clock", text: String(localized: "Your last words wait for the answer."), isWarning: false)
                .transition(.mokunAppear)
        }
        if let notice = talk.notice {
            TalkNote(
                symbol: talk.submitNoticeActive ? "exclamationmark.triangle" : "info.circle",
                text: notice, isWarning: talk.submitNoticeActive
            )
            .transition(.mokunAppear)
        }
    }

    /// A determinate bar once the download's size is known, else the spinner.
    @ViewBuilder
    private func modelProgress(_ preparation: TalkModeController.ModelPreparation) -> some View {
        Group {
            if let fraction = preparation.fraction {
                ProgressView(value: fraction)
                    .tint(MokunTheme.accent)
                    .frame(width: TalkModeMetrics.progressWidth)
                    .accessibilityValue(fraction.formatted(.percent.precision(.fractionLength(0))))
            } else {
                MokunSpinner()
            }
        }
        .transition(.mokunAppear)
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
        if talk.modelPreparation != nil { return String(localized: "Preparing the speech model…") }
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
        let spoken = state.messages.last { $0.isAssistant && $0.talk?.startedAt == runtime.startedAt && !$0.text.isEmpty }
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

    private var isCompact: Bool {
        TalkTurnPolicy.latinEquivalentLength(assistantText) > TalkModeMetrics.longAnswerLength
    }

    private var beingSize: CGFloat { isCompact ? TalkModeMetrics.compactBeingSize : TalkModeMetrics.beingSize }

    private var statusIcon: PresentationIcon { PresentationIcon(rawValue: runtime?.statusIcon ?? "") ?? .tool }

    private var levelSource: () -> Double? {
        let phase = phase
        let talk = talk
        return {
            phase == .speaking ? Double(talk.player?.level.value ?? 0) : Double(talk.micLevel.value)
        }
    }
}

/// The answer as flowing paragraphs. The stretch being spoken stands in ink and semibold inside its
/// paragraph, what was said before it is dimmed, what is still to come is muted; the stretch always
/// starts and ends on a word. The view follows the voice; scrolling by hand pauses that until the
/// next stretch or the jump button.
private struct TalkLyricsView: View {
    let paragraphs: [TalkCaptions.Paragraph]
    let span: Range<Int>?
    let settled: Bool

    @State private var following = true

    private var currentParagraph: Int? {
        span.flatMap { TalkCaptions.paragraph(containing: $0.lowerBound, in: paragraphs) }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.vertical) {
                VStack(spacing: 20) {
                    ForEach(paragraphs) { paragraph in
                        Text(styled(paragraph))
                            .lineSpacing(MokunType.heading * MokunType.answerLineSpacing)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .id(paragraph.id)
                            .transition(.mokunAppear)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 32)
                .animation(MokunMotion.standard, value: span)
                .animation(MokunMotion.fadeStep, value: paragraphs.count)
            }
            .scrollIndicators(.hidden)
            .onScrollPhaseChange { _, phase in
                if phase == .interacting { following = false }
            }
            .mask(fade)
            .overlay(alignment: .bottomTrailing) {
                if !following, span != nil {
                    Button { following = true; follow(proxy) } label: {
                        MokunSymbolImage(name: "arrow.down.to.line", pointSize: MokunIconSize.prominent, weight: .medium)
                    }
                    .buttonStyle(MokunIconButtonStyle(size: TalkModeMetrics.jumpButton, cornerRadius: TalkModeMetrics.jumpButton / 2, isActive: false))
                    .background(Circle().fill(MokunTheme.panelMuted))
                    .help(String(localized: "Jump to current sentence"))
                    .accessibilityLabel(String(localized: "Jump to current sentence"))
                    .transition(.mokunAppear)
                }
            }
            .animation(MokunMotion.standard, value: following)
            .onChange(of: currentParagraph) { _, _ in
                following = true
                follow(proxy)
            }
            .onChange(of: paragraphs.count) { _, _ in follow(proxy) }
            .onAppear { follow(proxy) }
        }
    }

    private func follow(_ proxy: ScrollViewProxy) {
        guard following, let currentParagraph else { return }
        withAnimation(MokunMotion.standard) { proxy.scrollTo(currentParagraph, anchor: .center) }
    }

    /// The paragraph with its heard, current and upcoming stretches in their own ink.
    private func styled(_ paragraph: TalkCaptions.Paragraph) -> AttributedString {
        let bounds = settled ? paragraph.range : (span ?? paragraph.range.upperBound..<paragraph.range.upperBound)
        let parts = TalkCaptions.split(paragraph, from: bounds.lowerBound, to: bounds.upperBound)
        let heard = settled ? MokunTheme.ink : MokunTheme.ink.opacity(MokunOpacity.faint)
        return run(parts.before, heard, .regular) + run(parts.within, MokunTheme.ink, settled ? .regular : .semibold)
            + run(parts.after, MokunTheme.inkMuted, .regular)
    }

    private func run(_ text: String, _ color: Color, _ weight: Font.Weight) -> AttributedString {
        var piece = AttributedString(text)
        piece.foregroundColor = color
        piece.font = MokunType.chrome(MokunType.heading, weight: weight)
        return piece
    }

    private var fade: some View {
        LinearGradient(
            stops: [
                .init(color: .clear, location: 0),
                .init(color: .black, location: TalkModeMetrics.lyricFade),
                .init(color: .black, location: 1 - TalkModeMetrics.lyricFade),
                .init(color: .clear, location: 1)
            ],
            startPoint: .top, endPoint: .bottom
        )
    }
}

/// A standing fact of the session as a quiet caption; a warning only when something failed.
private struct TalkNote: View {
    let symbol: String
    let text: String
    let isWarning: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: symbol)
                .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                .accessibilityHidden(true)
            Text(text)
        }
        .font(MokunType.chrome(MokunType.caption))
        .foregroundStyle(isWarning ? MokunTheme.warning : MokunTheme.inkMuted)
        .multilineTextAlignment(.center)
    }
}

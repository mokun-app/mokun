import MokunGUIKit
import SwiftUI

/// The beats of one rail group on the activity sheet (`contracts/rail-beats.json`): a hairline with a
/// dot per beat, the beat's thought as text, its calls as quiet items under it. A thought reads two lines
/// (a tap shows it whole); the one still streaming reads in a window of up to `ThoughtWindow.maxLines`.
struct TurnBeatList: View {
    let projection: RailBeatProjection
    let steps: [TurnStepSnapshot]
    var group: TurnGroup? = nil
    var mode: MokunSurfaceMode = .chat
    @State private var earlierShown = false
    @Environment(\.requestRailBodies) private var requestBodies

    private var byId: [String: TurnStepSnapshot] { Dictionary(steps.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }) }

    private var firstOpen: Int { earlierShown ? 0 : projection.visibleFrom }

    var body: some View {
        let lookup = byId
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            if firstOpen > 0 { earlierButton }
            ForEach(Array(projection.beats.enumerated()).dropFirst(firstOpen), id: \.element.id) { _, beat in
                TurnBeatRow(beat: beat, steps: lookup, group: group, liveThoughtId: projection.liveThoughtId, mode: mode)
            }
        }
        .task { requestBodies?() }
    }

    private var earlierButton: some View {
        Button {
            Haptics.selection()
            withTransaction(Transaction(animation: nil)) { earlierShown = true }
        } label: {
            HStack(spacing: CompanionSpace.s12) {
                Color.clear.frame(width: TurnSheetMetrics.glyphColumn)
                Text("\(projection.foldedSteps) earlier steps", comment: "Activity sheet: steps of a running group folded above its last beats; a tap shows them")
                    .companionFont(MokunType.railDetail)
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer(minLength: CompanionSpace.s0)
            }
            .frame(minHeight: OpaqueChromeMetrics.side)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// One beat: the spine on the left, the thought, then its calls.
struct TurnBeatRow: View {
    let beat: RailBeat
    let steps: [String: TurnStepSnapshot]
    let group: TurnGroup?
    let liveThoughtId: String?
    var mode: MokunSurfaceMode = .chat

    private var thoughts: [TurnStepSnapshot] { beat.thoughtIds.compactMap { steps[$0] } }
    private var isLive: Bool { liveThoughtId.map(beat.thoughtIds.contains) ?? false }

    var body: some View {
        HStack(alignment: .top, spacing: CompanionSpace.s12) {
            TurnBeatSpine(isLive: isLive)
                .frame(width: TurnSheetMetrics.glyphColumn)
            VStack(alignment: .leading, spacing: CompanionSpace.s0) {
                TurnBeatThought(thoughts: thoughts, isLive: isLive)
                ForEach(beat.chips) { chip in
                    TurnBeatChipLine(chip: chip, steps: steps, group: group, mode: mode)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The hairline of a beat with its dot; consecutive beats join into one line down the section.
struct TurnBeatSpine: View {
    let isLive: Bool

    /// Where the dot sits, level with the first line of the beat's text. @provenance design
    private static let dotTop: CGFloat = 14

    var body: some View {
        Rectangle()
            .fill(MokunTheme.borderSoft)
            .frame(width: 1)
            .frame(maxHeight: .infinity)
            .overlay(alignment: .top) {
                Circle()
                    .fill(isLive ? CompanionTheme.accent : MokunTheme.inkMuted)
                    .frame(width: 6, height: 6)
                    .padding(.top, Self.dotTop)
            }
            .accessibilityHidden(true)
    }
}

/// A beat's thought as text. Nothing for a beat whose thought carried none (the calls stand alone).
struct TurnBeatThought: View {
    let thoughts: [TurnStepSnapshot]
    let isLive: Bool

    private var text: String {
        thoughts
            .compactMap { ($0.reasoning ?? $0.summary).trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty }
            .joined(separator: "\n\n")
    }

    var body: some View {
        if isLive {
            liveThought
        } else if !text.isEmpty, let first = thoughts.first {
            NavigationLink {
                TurnStepDetailPage(
                    step: first, title: thoughtTitle, target: nil, status: nil, reason: nil, retried: []
                ) { TurnThinkingExpandedDetail(reasoning: text) }
                .environment(\.railPlacement, .sheet)
            } label: {
                Text(text)
                    .companionFont(MokunType.railDetail)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, TurnSheetMetrics.rowVertical)
                    .frame(minHeight: OpaqueChromeMetrics.side, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(text))
            .accessibilityHint(Text("Shows the whole thought"))
        }
    }

    private var thoughtTitle: String {
        let ms = thoughts.compactMap(\.thinkingDurationMs).reduce(0, +)
        return ms >= 500 ? formatThoughtDuration(ms) : String(localized: "Thought briefly")
    }

    /// The thought in flight: a bottom-anchored window of its newest lines, with the clock while nothing
    /// has streamed yet. It is not announced token by token (the text is hidden from VoiceOver).
    @ViewBuilder
    private var liveThought: some View {
        if text.isEmpty {
            TurnThinkingClock(step: thoughts.last)
                .frame(minHeight: OpaqueChromeMetrics.side, alignment: .leading)
        } else {
            ThoughtWindow(text: text)
                .padding(.vertical, TurnSheetMetrics.rowVertical)
                .accessibilityHidden(true)
        }
    }
}

/// "Thinking 4s": the running thought's clock, ticking once a second.
struct TurnThinkingClock: View {
    let step: TurnStepSnapshot?

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            SlideMorphText(Self.label(startedAt: step?.startedAt, now: context.date)) { piece in
                Text(piece)
                    .companionFont(MokunType.railDetail)
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
    }

    nonisolated static func label(startedAt: Double?, now: Date) -> String {
        guard let startedAt else { return String(localized: "Thinking") }
        let seconds = max(1, Int(now.timeIntervalSince1970 - startedAt / 1000))
        return String(localized: "Thinking \(elapsedLabel(seconds: seconds))", comment: "Rail: a thought in flight and how long it has run, e.g. Thinking 4s")
    }
}

/// The newest lines of a streaming thought: up to `maxLines` tall, anchored at the bottom, the top edge
/// fading out.
struct ThoughtWindow: View {
    let text: String
    /// Lines a streaming thought shows before its top scrolls away. @provenance design
    static let maxLines = 6
    @ScaledMetric(relativeTo: .footnote) private var lineHeight: CGFloat = 18
    @State private var contentHeight: CGFloat = 0

    private var windowHeight: CGFloat { min(contentHeight, lineHeight * CGFloat(Self.maxLines)) }

    var body: some View {
        ScrollView {
            Text(text)
                .companionFont(MokunType.railDetail)
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(GeometryReader { proxy in
                    Color.clear.preference(key: ThoughtHeightKey.self, value: proxy.size.height)
                })
        }
        .scrollDisabled(true)
        .defaultScrollAnchor(.bottom)
        .frame(height: contentHeight == 0 ? nil : windowHeight)
        .onPreferenceChange(ThoughtHeightKey.self) { contentHeight = $0 }
        .mask(alignment: .top) {
            VStack(spacing: CompanionSpace.s0) {
                LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
                    .frame(height: contentHeight > windowHeight ? lineHeight : 0)
                Color.black
            }
        }
    }
}

private struct ThoughtHeightKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// One call of a beat. A tool chip is the row the sheet always had (verb, target, fact, a page one tap
/// away); explored lookups are one line; agents, edit runs and browser cards keep their own rows.
struct TurnBeatChipLine: View {
    let chip: RailChip
    let steps: [String: TurnStepSnapshot]
    let group: TurnGroup?
    var mode: MokunSurfaceMode = .chat

    private var members: [TurnStepSnapshot] { chip.stepIds.compactMap { steps[$0] } }
    private var retried: [TurnStepSnapshot] { chip.retryIds.compactMap { steps[$0] } }

    var body: some View {
        let members = members
        if let last = members.last {
            switch chip.kind {
            case .explore:
                TurnExploreChipLine(chip: chip, members: members)
            case .agent:
                TurnAgentRailRow(members: members, agentId: chip.agentId, phase: chip.phase).padded
            case .run:
                runRow(members)
            case .tool where members.contains { $0.browser?.card != nil }:
                BrowserStepCardRows(steps: members).padded
            case .tool:
                TurnCursorStepLine(
                    step: last, mode: mode, mergedDetail: chip.count > 1 ? chip.targetsDetail : nil,
                    members: members, retried: retried)
            }
        }
    }

    private func runRow(_ members: [TurnStepSnapshot]) -> some View {
        let run = group?.runs?.first { $0.id == chip.runId }
        let recovered = Set(group?.recoveredStepIds ?? [])
        return TurnRunRailRow(
            run: run, members: members, isRunning: chip.phase == .running,
            rounds: run.map { TurnRunRound.rounds(of: $0, steps: steps, recovered: recovered) } ?? []
        ).padded
    }
}

private extension View {
    /// Agent, run and browser rows lay out their own line; on the sheet they get the row's padding.
    var padded: some View { padding(.vertical, TurnSheetMetrics.rowVertical) }
}

/// "Explored": reads and searches folded into one quiet line; a tap lists them, each opening its own page.
struct TurnExploreChipLine: View {
    let chip: RailChip
    let members: [TurnStepSnapshot]
    @Environment(\.dynamicTypeSize) private var typeSize

    private var running: Bool { chip.phase == .running }

    var body: some View {
        NavigationLink {
            ScrollView {
                VStack(alignment: .leading, spacing: CompanionSpace.s0) {
                    ForEach(members) { member in TurnCursorStepLine(step: member) }
                }
                .padding(.horizontal, CompanionSpace.s16)
            }
            .navigationTitle(Text(verbatim: RailBeats.exploredTitle))
            .navigationBarTitleDisplayMode(.inline)
            .environment(\.railPlacement, .sheet)
            .companionBackground()
        } label: {
            HStack(spacing: CompanionSpace.s8) {
                Image(systemName: "doc.text.magnifyingglass")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(width: TurnSheetMetrics.glyphColumn - CompanionSpace.s12)
                    .accessibilityHidden(true)
                VStack(alignment: typeSize.isAccessibilitySize ? .leading : .leading, spacing: CompanionSpace.s2) {
                    HStack(spacing: CompanionSpace.s8) {
                        Text(verbatim: RailBeats.exploredTitle)
                            .companionFont(MokunType.railTitle)
                            .foregroundStyle(CompanionTheme.ink)
                        if let targets = chip.targetsDetail, !typeSize.isAccessibilitySize {
                            Text(targets)
                                .companionFont(MokunType.railDetail)
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .lineLimit(1)
                                .truncationMode(.tail)
                        }
                    }
                    if let targets = chip.targetsDetail, typeSize.isAccessibilitySize {
                        Text(targets)
                            .companionFont(MokunType.railDetail)
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
                Spacer(minLength: CompanionSpace.s0)
                Text(chip.count.formatted())
                    .companionFont(MokunType.railDetail)
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.railInk)
                Image(systemName: "chevron.right")
                    .companionFont(MokunType.railChevron)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .padding(.vertical, TurnSheetMetrics.rowVertical)
            .frame(minHeight: OpaqueChromeMetrics.side)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}

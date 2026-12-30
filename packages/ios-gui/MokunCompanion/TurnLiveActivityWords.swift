import SwiftUI
import MokunGUIKit

/// What the running turn's line names now. It is a value, so a line that leaves is drawn from what it said,
/// not from what replaced it.
struct TurnLiveWords: Equatable {
    enum Kind: Equatable { case wait, plan, tool, thought, status, working }

    /// A wait for the person outranks what runs: the card below says what to decide.
    let waitStatus: ChatGenerationStatusKind?
    let plan: TurnLivePlanItem?
    /// The tool in flight, if any.
    let runningTool: TurnStepSnapshot?
    /// The thought in flight: the line says how long it has run, never what it says.
    let runningThought: TurnStepSnapshot?
    let liveStatus: ChatGenerationStatusKind?

    init(steps: [TurnStepSnapshot], liveStatus: ChatGenerationStatusKind?, plan: TurnLivePlanItem?) {
        switch liveStatus {
        case .awaitingPermission, .awaitingInput: waitStatus = liveStatus
        default: waitStatus = nil
        }
        self.plan = plan
        // A call that waits its turn is named only while none runs.
        runningTool = steps.last { $0.kind == .tool && $0.phase == .running }
            ?? steps.last { $0.kind == .tool && $0.phase == .pending }
        runningThought = steps.last { $0.kind == .thinking && ($0.phase == .running || $0.phase == .pending) }
        self.liveStatus = liveStatus
    }

    var kind: Kind {
        if waitStatus != nil { return .wait }
        if plan != nil { return .plan }
        if runningTool != nil { return .tool }
        if runningThought != nil { return .thought }
        if let liveStatus, !liveStatus.isIdlePlaceholder { return .status }
        return .working
    }
}

/// The words of the running turn's line: a change of kind swaps the whole line, a change inside one moves
/// only the words that differ.
struct TurnLiveWordsView: View {
    let words: TurnLiveWords
    var mode: MokunSurfaceMode = .chat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        SlideSwap(words, key: \.kind) { line($0) }
    }

    @ViewBuilder
    private func line(_ words: TurnLiveWords) -> some View {
        if let waitStatus = words.waitStatus {
            TurnLiveStatusBare(status: waitStatus, mode: mode)
        } else if let plan = words.plan {
            HStack(spacing: CompanionSpace.s8) {
                Text(plan.position)
                    .companionFont(CompanionTheme.chrome(MokunType.railDetailSize, weight: .semibold).followingChatText())
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .padding(.horizontal, CompanionSpace.s6)
                    .padding(.vertical, CompanionSpace.s2)
                    .background(RoundedRectangle(cornerRadius: CompanionRadius.segment, style: .continuous)
                        .fill(CompanionTheme.panelMuted))
                    .fixedSize()
                ActivityShimmeringText(text: plan.content, font: MokunType.railTitle, active: !reduceMotion)
            }
        } else if let runningTool = words.runningTool {
            HStack(spacing: CompanionSpace.s6) {
                ActivityShimmeringText(text: runningTool.displayTitle, font: MokunType.railTitle, active: !reduceMotion)
                    .fixedSize()
                if let target = runningTool.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines), !target.isEmpty,
                   !looksLikeTechnicalDump(target) {
                    SlideMorphText(target) { piece in
                        Text(piece)
                            .companionFont(MokunType.railMono)
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .truncationMode(.middle)
                    }
                }
            }
        } else if let runningThought = words.runningThought {
            TurnThinkingClock(step: runningThought)
        } else if let liveStatus = words.liveStatus, !liveStatus.isIdlePlaceholder {
            TurnLiveStatusBare(status: liveStatus, mode: mode)
        } else {
            Text("Working")
                .companionFont(MokunType.railTitle)
                .foregroundStyle(CompanionTheme.ink)
        }
    }
}

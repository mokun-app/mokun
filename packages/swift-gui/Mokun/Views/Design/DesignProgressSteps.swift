import MokunGUIKit
import SwiftUI

/// The three steps of making a design (getting ready, building or changing the page, checking it), in
/// two sizes: under the generating stage's sketch and in a slim strip above the page. The step is the
/// runtime's (`LiveTurnPresentation.designStage`); done, running and to come differ by shape.
enum DesignStepState: Equatable {
    case done, running, next
}

extension DesignStagePresentation {
    func state(of step: Stage) -> DesignStepState {
        let all = Stage.allCases
        guard let index = all.firstIndex(of: step), let running = all.firstIndex(of: stage) else { return .next }
        return index < running ? .done : index == running ? .running : .next
    }

    func name(of step: Stage) -> String {
        switch step {
        case .prepare: String(localized: "Getting ready")
        case .write: change ? String(localized: "Changing the page") : String(localized: "Building the page")
        case .check: String(localized: "Checking it")
        }
    }

    /// The name of the step that runs, as announced and as the strip shows it.
    var runningName: String { name(of: stage) }
}

/// The large size: the steps in a row, the live line and the elapsed time under them.
struct DesignProgressPanel: View {
    let progress: DesignStagePresentation
    /// What Mokun does right now; nil when the runtime names nothing.
    let line: String?
    let since: Date

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
        VStack(spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { steps }
                VStack(alignment: .leading, spacing: 4) { steps }
            }
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if let line {
                    Text(line)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                DesignGeneratingElapsed(since: since)
            }
            if progress.stage == .prepare {
                Text("You can do something else. Mokun keeps working.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(MokunTheme.panelBackground, in: shape)
        .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: 4)
        .accessibilityElement(children: .contain)
    }

    private var steps: some View {
        ForEach(DesignStagePresentation.Stage.allCases, id: \.self) { step in
            DesignProgressStepLabel(name: progress.name(of: step), state: progress.state(of: step))
        }
    }
}

private struct DesignProgressStepLabel: View {
    let name: String
    let state: DesignStepState

    /// The mark before a step's name. @provenance design
    private static let mark: CGFloat = 14

    var body: some View {
        HStack(spacing: 6) {
            switch state {
            case .done:
                MokunCheckBadge(size: Self.mark, label: String(localized: "Done"))
            case .running:
                Circle().strokeBorder(MokunTheme.accent, lineWidth: 4)
                    .frame(width: Self.mark, height: Self.mark)
                    .modifier(DesignBreathing())
                    .accessibilityHidden(true)
            case .next:
                Circle().strokeBorder(MokunTheme.inkMuted.opacity(MokunOpacity.strong), lineWidth: 1)
                    .frame(width: Self.mark, height: Self.mark)
                    .accessibilityHidden(true)
            }
            Text(name)
                .font(MokunType.chrome(MokunType.label, weight: state == .running ? .semibold : .regular))
                .foregroundStyle(state == .running ? MokunTheme.ink : MokunTheme.inkMuted)
                .lineLimit(1)
                .fixedSize()
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(state == .running ? .isSelected : [])
    }
}

/// The small size: three marks, the running step's name and the elapsed time.
struct DesignProgressStrip: View {
    let progress: DesignStagePresentation
    let startedAt: Date?

    @State private var appeared = Date()

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 4) {
                ForEach(DesignStagePresentation.Stage.allCases, id: \.self) { step in
                    mark(progress.state(of: step))
                }
            }
            .accessibilityHidden(true)
            Text(progress.runningName)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.tail)
            DesignGeneratingElapsed(since: startedAt ?? appeared)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    /// The running step is a bar, a done one a full dot, one to come an empty ring.
    @ViewBuilder private func mark(_ state: DesignStepState) -> some View {
        let dot = MokunIconSize.statusDot
        switch state {
        case .done: Circle().fill(MokunTheme.inkSecondary).frame(width: dot, height: dot)
        case .running: Capsule().fill(MokunTheme.accent).frame(width: dot * 2.5, height: dot).modifier(DesignBreathing())
        case .next: Circle().strokeBorder(MokunTheme.inkMuted, lineWidth: 1).frame(width: dot, height: dot)
        }
    }
}

/// The strip's place above the page: there once the page is up, until the turn ends.
struct DesignProgressStripSlot: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let phase = DesignGeneratingPhase(state: apiService.liveState)
        if let progress = phase.stage, store.preview.paint.hasPainted {
            DesignProgressStrip(progress: progress, startedAt: phase.startedAt)
        }
    }
}

/// Speaks each change of step once; it outlives the stage and the strip, and the live line is not spoken.
struct DesignStepAnnouncer: View {
    /// A preview that stays mounted off screen says nothing.
    let isShown: Bool

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        Color.clear
            .onChange(of: DesignGeneratingPhase(state: apiService.liveState).stage, initial: true) { _, progress in
                if isShown, let progress { MokunAnnouncer.announce(progress.runningName) }
            }
            .accessibilityHidden(true)
    }
}

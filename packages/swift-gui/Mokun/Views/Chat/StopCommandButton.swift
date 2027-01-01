import SwiftUI
import MokunGUIKit

/// The stops of the commands that the running calls among `steps` wait on.
struct StopCommandButtons: View {
    let steps: [TurnStepSnapshot]

    static func stoppable(_ steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
        steps.filter { $0.phase == .running && $0.shellTaskId != nil }
    }

    var body: some View {
        ForEach(Self.stoppable(steps)) { step in
            StopCommandButton(taskId: step.shellTaskId ?? "", command: step.command)
        }
    }
}

/// Room inside a row that is itself a button, for the stops to lie over: a button in a button gets no click.
struct StopCommandSlot: PreferenceKey {
    static let defaultValue: Anchor<CGRect>? = nil
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) { value = value ?? nextValue() }
}

extension View {
    func stopCommands(of steps: [TurnStepSnapshot]) -> some View {
        overlayPreferenceValue(StopCommandSlot.self) { slot in
            GeometryReader { row in
                if let slot {
                    HStack(spacing: StopCommandButton.spacing) { StopCommandButtons(steps: steps) }
                        .position(x: row[slot].midX, y: row[slot].midY)
                }
            }
        }
    }
}

/// Stops the one command a running call waits on; the answer goes on without it.
/// The composer's stop square, one size down.
struct StopCommandButton: View {
    let taskId: String
    let command: String?
    @Environment(MokunAPIService.self) private var apiService: MokunAPIService?
    @Environment(MokunAppState.self) private var appState: MokunAppState?
    @State private var stopping = false
    @State private var isHovered = false

    static let spacing: CGFloat = 6
    private static let side: CGFloat = 20
    private static let square: CGFloat = 6

    /// What `count` stops need in a row.
    static func room(for count: Int) -> CGSize {
        CGSize(width: CGFloat(count) * side + CGFloat(count - 1) * spacing, height: side)
    }

    private var help: String {
        [String(localized: "Stop this command"), command].compactMap { $0 }.joined(separator: "\n")
    }

    var body: some View {
        Button(action: stop) {
            RoundedRectangle(cornerRadius: MokunRadius.glyph, style: .continuous)
                .fill(isHovered ? MokunTheme.ink : MokunTheme.inkSecondary)
                .frame(width: Self.square, height: Self.square)
                .frame(width: Self.side, height: Self.side)
                .background(Circle().fill(isHovered ? MokunTheme.panelMuted : .clear))
                .overlay(Circle().strokeBorder(MokunTheme.border, lineWidth: 1))
                .contentShape(Circle().inset(by: -4))
        }
        .buttonStyle(.mokunPressable)
        .disabled(stopping)
        .opacity(stopping ? MokunOpacity.dimmed : 1)
        .onHover { isHovered = $0 }
        .help(help)
        .accessibilityLabel("Stop this command")
        .transition(.opacity)
    }

    private func stop() {
        guard let apiService else { return }
        stopping = true
        Task {
            let stopped = (try? await apiService.killInspectorShellTask(taskId)) ?? false
            guard !stopped else { return }
            stopping = false
            appState?.showToast(String(localized: "The command could not be stopped"), isError: true)
        }
    }
}

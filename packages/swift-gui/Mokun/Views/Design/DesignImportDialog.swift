import SwiftUI

/// The small dialog over the blurred shell while a design system is imported
/// (`ShellModalHost`, `ShellModal.designImport`): what the runtime is doing
/// right now, how far along the plan it is, then done or why it failed. The run
/// lives in `DesignTabStore.importRun`; this only lays it out.
struct DesignImportDialog: View {
    let store: DesignTabStore

    /// The last run shown, so the dialog keeps its face while it fades out
    /// after the store has let go of the run.
    @State private var retained: DesignImportRun?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var run: DesignImportRun? { store.importRun ?? retained }

    var body: some View {
        Group {
            if let run {
                content(run)
            } else {
                Color.clear
            }
        }
        .onChange(of: store.importRun, initial: true) { _, next in
            if let next { retained = next }
        }
    }

    private func content(_ run: DesignImportRun) -> some View {
        VStack(spacing: 16) {
            glyph(run)
            VStack(spacing: 6) {
                Text(run.title)
                    .mokunText(.panelTitle)
                    .foregroundStyle(MokunTheme.ink)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .contentTransition(.opacity)
                    .animation(MokunMotion.standard, value: run.title)
                    .accessibilityAddTraits(.isHeader)
                Text(run.status)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(run.isFailed ? MokunTheme.danger : MokunTheme.inkSecondary)
                    .multilineTextAlignment(.center)
                    .lineLimit(run.isFailed ? 4 : 2)
                    .textSelection(.enabled)
                    .contentTransition(.opacity)
            }
            .frame(maxWidth: .infinity, minHeight: 40, alignment: .top)
            if run.hasNotes {
                notes(run)
            } else if !run.isFailed {
                DesignImportBar(fraction: run.fraction, isActive: run.isRunning, tint: run.tint)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Import progress")
                    .accessibilityValue(run.fraction.map { $0.formatted(.percent.precision(.fractionLength(0))) } ?? run.status)
            }
            footer(run)
        }
        .animation(MokunMotion.standard, value: run.status)
        .padding(.horizontal, 32)
        .padding(.vertical, 28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onChange(of: run.status, initial: true) { _, text in
            AccessibilityNotification.Announcement(text).post()
        }
    }

    private func glyph(_ run: DesignImportRun) -> some View {
        Image(systemName: run.symbol)
            .font(MokunType.glyph(MokunIconSize.prominent, weight: .semibold))
            .foregroundStyle(run.tint)
            .contentTransition(.symbolEffect(.replace))
            .animation(MokunMotion.pop, value: run.symbol)
            .symbolEffect(.bounce, value: run.isFinished && !reduceMotion)
            .symbolEffect(.pulse, options: .repeating, isActive: run.isRunning && !reduceMotion)
            .frame(width: 48, height: 48)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(run.tint.opacity(MokunOpacity.tint))
            )
            .accessibilityHidden(true)
    }

    /// What the source could not carry over, worded by the runtime in the UI language.
    private func notes(_ run: DesignImportRun) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Import notes")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityAddTraits(.isHeader)
            ScrollView {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(run.warnings.enumerated()), id: \.offset) { _, warning in
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.warning)
                                .accessibilityHidden(true)
                            Text(warning.text)
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .fixedSize(horizontal: false, vertical: true)
                                .textSelection(.enabled)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: DesignImportMetrics.notesMaxHeight)
        }
    }

    @ViewBuilder
    private func footer(_ run: DesignImportRun) -> some View {
        if run.isFailed || run.hasNotes {
            Button("Close") { store.dismissImport() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
        } else {
            Group {
                if let counts = run.stepCounts {
                    Text("Step \(counts.step) of \(counts.steps)")
                        .contentTransition(.numericText())
                        .animation(MokunMotion.standard, value: counts.step)
                } else {
                    Color.clear
                }
            }
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            .monospacedDigit()
            .frame(height: 24)
        }
    }
}

/// A thin track that fills toward the plan's position. A highlight keeps
/// sweeping the filled part (or the whole track while nothing can be
/// measured) so a long step still reads as alive; Reduce Motion leaves the
/// bar still.
private struct DesignImportBar: View {
    let fraction: Double?
    let isActive: Bool
    let tint: Color

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            let filled = fraction.map { width * CGFloat(min(max($0, 0), 1)) } ?? width
            ZStack(alignment: .leading) {
                Capsule().fill(MokunTheme.panelMuted)
                Capsule()
                    .fill(tint.opacity(fraction == nil ? 0.22 : 1))
                    .frame(width: filled)
                    .overlay(alignment: .leading) { sweep(in: filled) }
                    .clipShape(Capsule())
            }
        }
        .frame(height: DesignImportMetrics.barHeight)
        .animation(MokunMotion.fill, value: fraction)
    }

    @ViewBuilder
    private func sweep(in filled: CGFloat) -> some View {
        if isActive && !reduceMotion {
            TimelineView(.animation) { timeline in
                let phase = timeline.date.timeIntervalSinceReferenceDate
                    .truncatingRemainder(dividingBy: DesignImportMetrics.sweepSeconds) / DesignImportMetrics.sweepSeconds
                let band = max(filled * DesignImportMetrics.sweepBand, DesignImportMetrics.barHeight * 4)
                Capsule()
                    .fill(LinearGradient(
                        colors: [.clear, Color.white.opacity(fraction == nil ? 0.5 : 0.38), .clear],
                        startPoint: .leading, endPoint: .trailing
                    ))
                    .frame(width: band)
                    .offset(x: -band + (filled + band) * CGFloat(phase))
            }
        }
    }
}

enum DesignImportMetrics {
    static let barHeight: CGFloat = 6
    /// One pass of the highlight across the bar.
    static let sweepSeconds: Double = 1.6
    /// The highlight's width as a share of the filled part.
    static let sweepBand: CGFloat = 0.35
    /// The notes list scrolls past this height, so the card keeps its size.
    static let notesMaxHeight: CGFloat = 120
}

extension DesignImportRun {
    var isFailed: Bool {
        if case .failed = outcome { return true }
        return false
    }

    var isFinished: Bool {
        if case .finished = outcome { return true }
        return false
    }

    /// A finished import with something to tell stays until Close.
    var hasNotes: Bool { isFinished && !warnings.isEmpty }

    var symbol: String {
        switch outcome {
        case .running: return "swatchpalette"
        case .finished: return "checkmark"
        case .failed: return "exclamationmark.triangle"
        }
    }

    var tint: Color {
        switch outcome {
        case .running: return MokunTheme.accent
        case .finished: return MokunTheme.success
        case .failed: return MokunTheme.danger
        }
    }
}

/// Connects an import run to the shell: the runtime's progress records go
/// into the store, and the dialog shows while a run is on screen.
struct DesignImportWiring: ViewModifier {
    let store: DesignTabStore
    let apiService: MokunAPIService
    let appState: MokunAppState

    func body(content: Content) -> some View {
        content
            .onChange(of: apiService.workspace.designSystemImportProgress) { _, progress in
                store.noteImportProgress(progress)
            }
            .onChange(of: store.importRun != nil) { _, isShown in
                if isShown {
                    appState.presentDesignImport()
                } else if appState.presentedModal == .designImport {
                    appState.dismissModal()
                }
            }
            // Hidden by something else than Close: an import that ended has nothing left to show.
            .onChange(of: appState.presentedModal) { old, new in
                if old == .designImport, new != .designImport { store.dismissEndedImport() }
            }
    }
}

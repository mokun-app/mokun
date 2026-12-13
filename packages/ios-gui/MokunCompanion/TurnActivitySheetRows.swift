import SwiftUI
import MokunGUIKit

/// A step's glyph on the activity sheet: what the step did (read, search, run, edit) in the muted ink, so a
/// settled success needs no mark of its own. Only a state that differs shows: the running dot, a failure's
/// cross, a stop.
struct TurnSheetGlyph: View {
    let step: TurnStepSnapshot

    var body: some View {
        glyph
            .frame(width: TurnSheetMetrics.glyphColumn)
            .accessibilityHidden(step.phase == .completed)
    }

    @ViewBuilder
    private var glyph: some View {
        switch step.phase {
        case .running, .pending:
            TurnRunningDot()
        case .failed:
            Image(systemName: "xmark")
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.danger)
                .accessibilityLabel(String(localized: "Failed"))
        case .cancelled:
            Image(systemName: "circle.slash")
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityLabel(String(localized: "Stopped"))
        case .completed:
            Image(systemName: step.kind == .thinking ? "brain" : presentationSymbolName(step.icon))
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }
}

/// The hairline between two rows of a sheet section, starting where the rows' words start.
struct TurnSheetSeparator: View {
    var body: some View {
        Rectangle()
            .fill(CompanionTheme.borderSoft)
            .frame(height: 1)
            .padding(.leading, TurnSheetMetrics.textInset)
            .accessibilityHidden(true)
    }
}

enum TurnSheetMetrics {
    /// The glyph column of a sheet row. @provenance design
    static let glyphColumn = CompanionSpace.s24
    static let rowVertical = CompanionSpace.s10
    /// Where a row's words start: the glyph column and the gap after it. @provenance derived
    static let textInset = glyphColumn + CompanionSpace.s12
}

/// One step opened from the activity sheet: its glyph and verb, the target and the facts once, a
/// failure's reason in full, then what the step returned. No card: the page is the step.
struct TurnStepDetailPage<Content: View>: View {
    let step: TurnStepSnapshot
    let title: String
    /// The step's target, a path or command.
    let target: String?
    /// Outcome and duration, "10 results · 4s".
    let status: String?
    /// A failure's reason in full; the row truncates it.
    let reason: String?
    let retried: [TurnStepSnapshot]
    @ViewBuilder var content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: CompanionSpace.s16) {
                HStack(alignment: .top, spacing: CompanionSpace.s12) {
                    TurnSheetGlyph(step: step).padding(.top, CompanionSpace.s4)
                    VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                        Text(title)
                            .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                            .foregroundStyle(CompanionTheme.ink)
                        if let target {
                            Text(target)
                                .companionFont(MokunType.railMono)
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .textSelection(.enabled)
                        }
                        if let status {
                            Text(status)
                                .companionFont(MokunType.railDetail)
                                .monospacedDigit()
                                .foregroundStyle(MokunTheme.railInk)
                        }
                    }
                }
                if let reason {
                    Text(reason)
                        .companionFont(CompanionTheme.chrome(CompanionType.body))
                        .foregroundStyle(CompanionTheme.ink)
                        .textSelection(.enabled)
                }
                if !retried.isEmpty { TurnRetryLine(steps: retried, showsReason: true) }
                content()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, CompanionSpace.s20)
            .padding(.vertical, CompanionSpace.s12)
        }
        .companionBackground()
        .navigationBarTitleDisplayMode(.inline)
    }
}

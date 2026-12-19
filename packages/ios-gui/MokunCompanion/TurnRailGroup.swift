import SwiftUI
import MokunGUIKit

/// Collapse summary, always one line. `title` is the headline in the secondary ink; `chips` is the
/// activity line under an open header, in rail ink at caption size. Failed chips stay in the danger tone.
struct ExploreCollapseSummaryText: View {
    /// `section` is a short turn's section title on the activity sheet; `sectionOpen` / `sectionShut` a long
    /// turn's section line, open or folded.
    enum Style { case title, chips, section, sectionOpen, sectionShut }

    let parts: [TurnGroup.HeaderPart]
    var style: Style = .title
    var lines = 1

    private var font: CompanionFont {
        switch style {
        case .title, .sectionShut: MokunType.railTitle
        case .sectionOpen: CompanionTheme.chrome(MokunType.railTitleSize, weight: .semibold).followingChatText()
        case .section: MokunType.railSection
        case .chips: MokunType.railDetail
        }
    }

    var body: some View {
        Text(attributedSummary)
            .companionFont(font)
            .monospacedDigit()
            .contentTransition(style == .chips ? .numericText() : .identity)
            .animation(CompanionMotion.quick, value: parts.map(\.text))
            .lineLimit(lines)
            .truncationMode(.tail)
    }

    private var attributedSummary: AttributedString {
        let muted = switch style {
        case .chips: MokunTheme.railInk
        case .sectionOpen, .sectionShut: CompanionTheme.ink
        case .title, .section: MokunTheme.inkSecondary
        }
        let danger = MokunTheme.danger
        var result = AttributedString()
        for (index, part) in parts.enumerated() {
            if index > 0 {
                var sep = AttributedString(", ")
                sep.foregroundColor = MokunTheme.railInk
                result.append(sep)
            }
            var chunk = AttributedString(part.text)
            chunk.foregroundColor = part.isFailed ? danger : muted
            result.append(chunk)
        }
        return result
    }
}

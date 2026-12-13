import SwiftUI

/// The trailing end of the bar's page field: a deck's "Slide n of N" with the step buttons (the agent's
/// `deckGo`), or a film's "Scene n of N · time". They sit beside the field's menu button, never inside it,
/// so a click on them does not open the page menu.
struct DesignPageFieldReadout: View {
    let host: DesignPreviewHost
    let field: DesignPageField

    var body: some View {
        if let slide = field.slide {
            HStack(spacing: 2) {
                readout(String(localized: "Slide \(slide.number) of \(slide.total)"))
                MokunToolbarButton(
                    systemImage: "chevron.left", help: "Previous slide", size: MokunControlSize.miniIcon
                ) { host.goDeck(.prev) }
                .disabled(!slide.hasPrevious)
                MokunToolbarButton(
                    systemImage: "chevron.right", help: "Next slide", size: MokunControlSize.miniIcon
                ) { host.goDeck(.next) }
                .disabled(!slide.hasNext)
            }
        } else if let state = host.motion {
            // A playing film moves on between the agent's reports.
            TimelineView(.periodic(from: host.motionReportedAt, by: 0.1)) { context in
                readout(Self.filmText(state, at: state.time(after: context.date.timeIntervalSince(host.motionReportedAt))))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Self.filmText(state, at: state.time))
        }
    }

    private func readout(_ text: String) -> some View {
        Text(verbatim: text)
            .font(MokunType.chrome(MokunType.caption))
            .monospacedDigit()
            .foregroundStyle(MokunTheme.inkSecondary)
            .lineLimit(1)
            .fixedSize()
    }

    /// "Scene 2 of 5 · 0:03.2"; the time alone while no scene has started.
    static func filmText(_ state: DesignMotionState, at time: Double) -> String {
        let clock = DesignFilmReadout.timeText(time)
        guard let scene = DesignFilmReadout.scene(in: state, at: time) else { return clock }
        return "\(String(localized: "Scene \(scene.number) of \(scene.total)")) · \(clock)"
    }
}

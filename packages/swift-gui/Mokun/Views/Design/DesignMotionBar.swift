import SwiftUI

/// The transport bar under a motion page in the Design preview: play / pause,
/// the film's time and scene, and a scrubber over its duration with the scenes
/// as marks (their id on hover). It follows what the page agent reports
/// (`DesignPreviewHost.motion`) and shows nothing for any other page. A drag
/// seeks the film; the host sends the seeks at the pace the page can take
/// (`DesignMotionSeekThrottle`). Mirrors the runtime's `motion` / `motionGo`
/// messages (`contracts/design-preview-agent.json`).
struct DesignMotionBar: View {
    let host: DesignPreviewHost
    /// The shown page's open comments that carry a moment, drawn on the scrubber at their time.
    var markers: [DesignMotionMarker] = []
    /// A marker was clicked; the film has already sought to it.
    var onMarker: (DesignMotionMarker) -> Void = { _ in }

    /// The time under the pointer while the reader drags; the agent's reports wait until the release.
    @State private var dragTime: Double?

    /// What an arrow key or an accessibility adjustment moves the film by, seconds: the unit the clock counts in.
    private let step = 1.0
    /// A marker's diameter, and how far a press may be from its centre to count as on it.
    private static let markerSize: CGFloat = 14
    private static let markerReach = Double(markerSize) / 2 + 2
    /// A press that moves less than this is a click, not a drag.
    private static let clickSlop: CGFloat = 3

    var body: some View {
        if let state = host.motion {
            let reportedAt = host.motionReportedAt
            VStack(spacing: 0) {
                MokunDivider(strength: .section)
                TimelineView(.animation(paused: !state.playing || dragTime != nil)) { context in
                    let shown = dragTime ?? state.time(after: context.date.timeIntervalSince(reportedAt))
                    row(state, shown: shown)
                }
            }
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Playback")
        }
    }

    private func row(_ state: DesignMotionState, shown: Double) -> some View {
        HStack(spacing: 8) {
            MokunToolbarButton(
                systemImage: state.playing ? "pause.fill" : "play.fill",
                help: .verbatim(state.playing ? String(localized: "Pause") : String(localized: "Play")),
                size: MokunControlSize.miniIcon
            ) {
                if state.playing { host.pauseMotion() } else { host.playMotion() }
            }
            Text(state.moment(at: shown).caption)
                .font(MokunType.chrome(MokunType.caption))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(width: 104, alignment: .leading)
                .accessibilityHidden(true)
            scrubber(state, shown: shown)
            Text(DesignMotionClock.text(state.duration))
                .font(MokunType.chrome(MokunType.caption))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 10)
        .frame(minHeight: MokunControlSize.compactIcon)
    }

    private func scrubber(_ state: DesignMotionState, shown: Double) -> some View {
        GeometryReader { proxy in
            let width = max(proxy.size.width, 1)
            let x = { (time: Double) -> CGFloat in width * CGFloat(min(1, max(0, time / state.duration))) }
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(MokunTheme.borderSoft)
                    .frame(height: 4)
                Capsule()
                    .fill(MokunTheme.accent)
                    .frame(width: x(shown), height: 4)
                ForEach(Array(state.scenes.enumerated()), id: \.offset) { index, scene in
                    let end = index + 1 < state.scenes.count ? state.scenes[index + 1].at : state.duration
                    Color.clear
                        .frame(width: max(x(end) - x(scene.at), 1), height: MokunControlSize.miniIcon)
                        .contentShape(Rectangle())
                        .help(scene.id)
                        .offset(x: x(scene.at))
                    if scene.at > 0 {
                        Rectangle()
                            .fill(MokunTheme.inkMuted)
                            .frame(width: 2, height: 8)
                            .offset(x: x(scene.at) - 1)
                            .allowsHitTesting(false)
                    }
                }
                ForEach(markers) { marker in
                    markerBadge(marker)
                        .offset(x: x(marker.at) - Self.markerSize / 2, y: -Self.markerSize / 3)
                }
                Circle()
                    .fill(MokunTheme.accent)
                    .frame(width: 12, height: 12)
                    .offset(x: x(shown) - 6)
                    .allowsHitTesting(false)
            }
            .frame(maxHeight: .infinity)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { drag in
                        guard pressedMarker(drag, markers, width) == nil else { return }
                        seek(to: Double(drag.location.x / width) * state.duration, state: state)
                    }
                    .onEnded { drag in
                        if let marker = pressedMarker(drag, markers, width) {
                            seek(to: marker.at, state: state, final: true)
                            onMarker(marker)
                        } else {
                            seek(to: Double(drag.location.x / width) * state.duration, state: state, final: true)
                        }
                        dragTime = nil
                    }
            )
        }
        .frame(height: MokunControlSize.miniIcon)
        .focusable()
        .onKeyPress(.leftArrow) { nudge(-step, from: shown) }
        .onKeyPress(.rightArrow) { nudge(step, from: shown) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Playback position")
        .accessibilityValue(valueText(state, shown: shown))
        .accessibilityActions {
            ForEach(markers) { marker in
                Button(String(localized: "Pin \(marker.number)") + " · " + marker.caption) {
                    host.seekMotion(to: marker.at, final: true)
                    onMarker(marker)
                }
            }
        }
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: _ = nudge(step, from: shown)
            case .decrement: _ = nudge(-step, from: shown)
            @unknown default: break
            }
        }
    }

    /// A numbered marker as the page's pins draw theirs; it takes no hits itself — the scrubber's gesture
    /// decides, so a drag that starts beside or on it still moves the thumb.
    private func markerBadge(_ marker: DesignMotionMarker) -> some View {
        Text("\(marker.number)")
            .font(MokunType.chrome(MokunType.badge, weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(MokunTheme.accent)
            .frame(width: Self.markerSize, height: Self.markerSize)
            .background(Circle().fill(MokunTheme.panelBackground))
            .background(Circle().fill(MokunTheme.accent.opacity(MokunOpacity.tint)))
            .overlay(Circle().stroke(MokunTheme.accentFill.opacity(MokunOpacity.faint), lineWidth: 1))
            .allowsHitTesting(false)
    }

    /// The marker a press that has not become a drag is on.
    private func pressedMarker(_ drag: DragGesture.Value, _ markers: [DesignMotionMarker], _ width: CGFloat) -> DesignMotionMarker? {
        guard abs(drag.translation.width) < Self.clickSlop else { return nil }
        return DesignMotionMarker.marker(at: Double(drag.startLocation.x), in: markers, width: Double(width), reach: Self.markerReach)
    }

    private func seek(to time: Double, state: DesignMotionState, final: Bool = false) {
        let clamped = min(state.duration, max(0, time))
        dragTime = clamped
        host.seekMotion(to: clamped, final: final)
    }

    private func nudge(_ delta: Double, from shown: Double) -> KeyPress.Result {
        host.seekMotion(to: shown + delta, final: true)
        return .handled
    }

    private func valueText(_ state: DesignMotionState, shown: Double) -> String {
        let position = state.moment(at: shown).caption
        let total = DesignMotionClock.text(state.duration)
        return String(localized: "\(position) of \(total)")
    }
}

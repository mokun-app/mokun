import SwiftUI

/// The face of talk mode: an apricot orb with two eyes whose outline slowly morphs. The phase comes
/// from the runtime; while it speaks, `level` (0…1, the RMS of the audio that is playing) shapes
/// the orb, and without a level it talks to a gentle rhythm of its own. Pass `levelSource` when the
/// level changes at audio rate.
///
/// This view is clocked by a `TimelineView` confined to its own small canvas. That is right on the
/// iPhone and on any surface without a long transcript; a Mac window re-renders its whole view tree
/// per tick, so the Mac hosts the same `TalkBeingRenderer` in `MokunLayerCanvas` (`TalkBeingLayerView`
/// in swift-gui).
///
/// Reduced motion holds the pose: no morph, scale, rings, tilt, sheen or eye movement.
public struct TalkBeing: View {
    public var phase: TalkBeingPhase
    /// Read when a frame is drawn, so a level that changes at audio rate never invalidates the parent view.
    public var levelSource: () -> Double?
    /// The orb's diameter in points: about 210 on the Mac, 180 on the iPhone.
    public var size: CGFloat

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var renderer = TalkBeingRenderer()

    public init(phase: TalkBeingPhase, level: Double? = nil, size: CGFloat = 180) {
        self.init(phase: phase, size: size, levelSource: { level })
    }

    public init(phase: TalkBeingPhase, size: CGFloat = 180, levelSource: @escaping () -> Double?) {
        self.phase = phase
        self.size = size
        self.levelSource = levelSource
    }

    public var body: some View {
        let stage = size * TalkBeingRenderer.stageFactor
        TimelineView(.animation(minimumInterval: nil, paused: reduceMotion)) { timeline in
            Canvas { graphics, canvas in
                renderer.draw(
                    graphics, canvas: canvas, orbSize: size,
                    time: timeline.date.timeIntervalSinceReferenceDate,
                    phase: phase, level: levelSource(), reduceMotion: reduceMotion
                )
            }
            .frame(width: stage, height: stage)
        }
        .frame(width: size, height: size)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(phase.label)
        .accessibilityAddTraits(.isImage)
    }
}

#Preview("Phases") {
    VStack(spacing: 24) {
        HStack(spacing: 24) {
            ForEach(TalkBeingPhase.allCases, id: \.self) { phase in
                VStack(spacing: 8) {
                    TalkBeing(phase: phase, size: 150)
                        .frame(width: 240, height: 240)
                    Text(phase.label).font(.caption)
                }
            }
        }
        HStack(spacing: 24) {
            TalkBeing(phase: .speaking, level: 0.15, size: 150)
            TalkBeing(phase: .speaking, level: 0.6, size: 150)
            TalkBeing(phase: .speaking, level: 1, size: 150)
        }
        .frame(height: 240)
    }
    .padding(40)
}

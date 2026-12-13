import AppKit
import MokunGUIKit
import SwiftUI

/// A canvas that redraws on its own display-link clock into a Core Animation
/// layer. A `TimelineView` tick re-renders the hosting window: AppKit lays the
/// whole view tree out again, so a perpetual animation costs what the largest
/// screen in the window costs. This one only replaces its layer's contents, so
/// its cost is the drawing itself wherever it sits.
///
/// Drawing only: the view never takes a click. Put gestures and accessibility
/// on the SwiftUI view around it.
struct MokunLayerCanvas: NSViewRepresentable {
    typealias Draw = (GraphicsContext, CGSize, Date) -> Void

    /// Seconds between frames while running.
    var frameInterval: TimeInterval
    /// A paused canvas keeps its last frame and redraws only when `draw` changes.
    var paused = false
    var draw: Draw

    func makeNSView(context: Context) -> LayerCanvasView {
        let view = LayerCanvasView()
        view.configure(frameInterval: frameInterval, paused: paused, draw: draw)
        return view
    }

    func updateNSView(_ view: LayerCanvasView, context: Context) {
        view.configure(frameInterval: frameInterval, paused: paused, draw: draw)
    }

    /// Display-link frequency for a frame interval, at least one frame a second.
    static func framesPerSecond(frameInterval: TimeInterval) -> Float {
        guard frameInterval > 0 else { return 1 }
        return Float(max(1, (1 / frameInterval).rounded()))
    }

    final class LayerCanvasView: NSView {
        private let canvasLayer = CALayer()
        private var link: CADisplayLink?
        private var frameInterval: TimeInterval = 1
        private var paused = false
        private var draw: Draw = { _, _, _ in }
        private var renderer: ImageRenderer<Frame>?

        override init(frame frameRect: NSRect) {
            super.init(frame: frameRect)
            wantsLayer = true
            // A new frame replaces the old one; it must not cross-fade into it.
            canvasLayer.actions = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull()]
            layer?.addSublayer(canvasLayer)
        }

        required init?(coder: NSCoder) {
            fatalError("init(coder:) is not used")
        }

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        func configure(frameInterval: TimeInterval, paused: Bool, draw: @escaping Draw) {
            self.frameInterval = frameInterval
            self.paused = paused
            self.draw = draw
            syncLink()
            render()
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            link?.invalidate()
            link = nil
            guard window != nil else { return }
            let link = displayLink(target: self, selector: #selector(tick))
            link.add(to: .main, forMode: .common)
            self.link = link
            syncLink()
            render()
        }

        override func viewDidChangeBackingProperties() {
            super.viewDidChangeBackingProperties()
            render()
        }

        override func layout() {
            super.layout()
            guard canvasLayer.frame != bounds else { return }
            canvasLayer.frame = bounds
            render()
        }

        private func syncLink() {
            guard let link else { return }
            let rate = MokunLayerCanvas.framesPerSecond(frameInterval: frameInterval)
            link.preferredFrameRateRange = CAFrameRateRange(minimum: rate, maximum: rate, preferred: rate)
            link.isPaused = paused
        }

        @objc private func tick() {
            render()
        }

        private func render() {
            let size = bounds.size
            guard let window, size.width >= 1, size.height >= 1 else { return }
            let scale = window.backingScaleFactor
            guard let context = CGContext(
                data: nil,
                width: Int((size.width * scale).rounded(.up)),
                height: Int((size.height * scale).rounded(.up)),
                bitsPerComponent: 8,
                bytesPerRow: 0,
                space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return }
            context.scaleBy(x: scale, y: scale)
            let frame = Frame(size: size, date: Date(), draw: draw)
            let renderer = self.renderer ?? ImageRenderer(content: frame)
            renderer.content = frame
            self.renderer = renderer
            renderer.render(rasterizationScale: scale) { _, drawFrame in drawFrame(context) }
            canvasLayer.contentsScale = scale
            canvasLayer.contents = context.makeImage()
        }
    }

    /// One frame, in the canvas API the drawing code is written against.
    struct Frame: View {
        let size: CGSize
        let date: Date
        let draw: Draw

        var body: some View {
            Canvas { graphics, canvasSize in
                draw(graphics, canvasSize, date)
            }
            .frame(width: size.width, height: size.height)
        }
    }
}

/// The talk-mode being on the Mac: MokunGUIKit's `TalkBeingRenderer` in a layer canvas, so its
/// perpetual animation never re-renders the window around it. `levelSource` is read per frame.
struct TalkBeingLayerView: View {
    var phase: TalkBeingPhase
    var size: CGFloat = 210
    var levelSource: () -> Double? = { nil }

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var renderer = TalkBeingRenderer()

    var body: some View {
        let stage = size * TalkBeingRenderer.stageFactor
        MokunLayerCanvas(frameInterval: 1.0 / 30, paused: reduceMotion || scenePhase != .active) { graphics, canvas, date in
            renderer.draw(
                graphics, canvas: canvas, orbSize: size,
                time: date.timeIntervalSinceReferenceDate,
                phase: phase, level: levelSource(), reduceMotion: reduceMotion
            )
        }
        .frame(width: stage, height: stage)
        .frame(width: size, height: size)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(phase.label)
        .accessibilityAddTraits(.isImage)
    }
}

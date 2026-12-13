// MermaidZoomScrollView.swift
// The viewer's pan / zoom surface. Zoom changes the drawing's real layout size (the
// web view's frame), never a transform, so scroll extents stay exact and WebKit redraws
// the vectors crisply. All numbers come from `MermaidLayout`; this class owns gestures.

import MokunGUIKit
import UIKit

@MainActor
final class MermaidZoomScrollView: UIScrollView, UIGestureRecognizerDelegate {
    /// Space around a drawing larger than the viewport. @provenance design — one text-scale step of air.
    static let inset: Double = 24

    var onScale: ((Double) -> Void)?
    private(set) var scale: Double = 1
    private let natural: MermaidSize
    private let svgView: MermaidSVGWebView?
    private let canvas = UIView()
    private var hasFitted = false

    init(diagram: MermaidDiagram, background: String) {
        natural = diagram.size
        svgView = MermaidSVGWebView.make()
        super.init(frame: .zero)
        contentInsetAdjustmentBehavior = .never
        showsVerticalScrollIndicator = false
        showsHorizontalScrollIndicator = false
        alwaysBounceHorizontal = false
        alwaysBounceVertical = false
        addSubview(canvas)
        if let svgView {
            canvas.addSubview(svgView)
            svgView.load(diagram.svg, background: background)
        }
        let pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched(_:)))
        pinch.delegate = self
        addGestureRecognizer(pinch)
        let doubleTap = UITapGestureRecognizer(target: self, action: #selector(doubleTapped(_:)))
        doubleTap.numberOfTapsRequired = 2
        addGestureRecognizer(doubleTap)
        isAccessibilityElement = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width > 0, bounds.height > 0 else { return }
        if hasFitted {
            arrange()
        } else {
            hasFitted = true
            setScale(fitScale(), anchor: nil)
        }
    }

    // MARK: - Zoom

    func fit() { setScale(fitScale(), anchor: nil) }

    func actualSize() { setScale(1, anchor: nil) }

    func step(_ direction: Int) { setScale(MermaidLayout.steppedZoom(from: scale, direction: direction), anchor: nil) }

    private func fitScale() -> Double {
        let room = Self.inset * 2
        return MermaidLayout.viewerFit(
            natural: natural,
            available: MermaidSize(width: Double(bounds.width) - room, height: Double(bounds.height) - room)
        )
    }

    /// Zoom to `target`, keeping the diagram point under `anchor` (a viewport point; the
    /// centre when nil) where it is.
    private func setScale(_ target: Double, anchor: CGPoint?) {
        let next = MermaidLayout.clampZoom(target)
        let viewport = bounds.size
        let focus = anchor ?? CGPoint(x: viewport.width / 2, y: viewport.height / 2)
        let before = (scale: scale, x: axis(natural.width, scale, viewport.width), y: axis(natural.height, scale, viewport.height))
        let origin = contentOffset
        scale = next
        arrange()
        let after = (scale: next, x: axis(natural.width, next, viewport.width), y: axis(natural.height, next, viewport.height))
        let x = MermaidLayout.zoomedOffset(
            offset: origin.x, anchor: focus.x, natural: natural.width,
            old: (before.scale, before.x), new: (after.scale, after.x), viewport: viewport.width
        )
        let y = MermaidLayout.zoomedOffset(
            offset: origin.y, anchor: focus.y, natural: natural.height,
            old: (before.scale, before.y), new: (after.scale, after.y), viewport: viewport.height
        )
        contentOffset = CGPoint(x: x, y: y)
        onScale?(scale)
    }

    private func axis(_ drawing: Double, _ scale: Double, _ viewport: CGFloat) -> MermaidAxisLayout {
        MermaidLayout.viewerAxis(drawing: drawing * scale, viewport: Double(viewport), inset: Self.inset)
    }

    /// Sizes the document and places the drawing for the current scale.
    private func arrange() {
        let viewport = bounds.size
        let x = axis(natural.width, scale, viewport.width)
        let y = axis(natural.height, scale, viewport.height)
        let size = CGSize(width: x.documentLength, height: y.documentLength)
        canvas.frame = CGRect(origin: .zero, size: size)
        contentSize = size
        svgView?.frame = CGRect(x: x.origin, y: y.origin, width: natural.width * scale, height: natural.height * scale)
    }

    /// A gesture location as a point of the visible viewport.
    private func viewportPoint(of recognizer: UIGestureRecognizer) -> CGPoint {
        let point = recognizer.location(in: self)
        return CGPoint(x: point.x - contentOffset.x, y: point.y - contentOffset.y)
    }

    // MARK: - Gestures

    @objc private func pinched(_ recognizer: UIPinchGestureRecognizer) {
        guard recognizer.state == .changed else { return }
        setScale(scale * Double(recognizer.scale), anchor: viewportPoint(of: recognizer))
        recognizer.scale = 1
    }

    /// Double tap toggles between the fitted view and actual size around the tap.
    @objc private func doubleTapped(_ recognizer: UITapGestureRecognizer) {
        let fitted = fitScale()
        let atFit = abs(scale - fitted) < 0.01 * fitted
        setScale(atFit ? 1 : fitted, anchor: viewportPoint(of: recognizer))
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool {
        true
    }
}

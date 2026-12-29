// DesignGeneratingCompositions.swift
// The page layouts the generating sketch draws, authored on a 16:10 sheet in
// unit coordinates, one family per kind of page: the sketch never shows a
// layout of another kind, and the neutral one claims none. Mirrors Tauri
// `features/design/design-generating-compositions.ts`.

import CoreGraphics

extension DesignGeneratingSketch {
    private static func shape(_ kind: Kind, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ tone: Tone) -> Primitive {
        Primitive(kind: kind, rect: CGRect(x: x, y: y, width: w, height: h), tone: tone)
    }

    private static func dim(_ label: String, _ x1: CGFloat, _ y1: CGFloat, _ x2: CGFloat, _ y2: CGFloat) -> Dimension {
        Dimension(label: label, from: CGPoint(x: x1, y: y1), to: CGPoint(x: x2, y: y2))
    }

    private static func guides(vertical: [CGFloat], horizontal: [CGFloat]) -> [Guide] {
        vertical.map { Guide(axis: .vertical, position: $0) } + horizontal.map { Guide(axis: .horizontal, position: $0) }
    }

    /// What the sketch may claim about the page being written; `unknown` until the type is.
    enum PageKind: Hashable, CaseIterable {
        case unknown, website, slides, dashboard, screens, document, object

        /// A design output type (runtime `DesignOutputType`), or the medium of the page once it has one.
        init(outputType: String?) {
            switch outputType {
            case "website": self = .website
            case "deck": self = .slides
            case "dashboard": self = .dashboard
            case "app_mockup", "wireframe": self = .screens
            case "document", "research", "resume", "html_email": self = .document
            case "object_3d": self = .object
            default: self = .unknown
            }
        }
    }

    /// The layouts of one kind: the authored one and its mirror image, so every turn still morphs.
    static func compositions(for kind: PageKind) -> [Composition] {
        families[kind] ?? []
    }

    private static let families: [PageKind: [Composition]] = PageKind.allCases.reduce(into: [:]) { families, kind in
        let base = layout(of: kind)
        families[kind] = [base, mirrored(base)]
    }

    private static func layout(of kind: PageKind) -> Composition {
        switch kind {
        case .unknown: neutral
        case .website: landing
        case .slides: slides
        case .dashboard: dashboard
        case .screens: phones
        case .document: document
        case .object: poster
        }
    }

    private static func mirrored(_ composition: Composition) -> Composition {
        let flip = { (point: CGPoint) in CGPoint(x: 1 - point.x, y: point.y) }
        return Composition(
            guides: composition.guides.map { $0.axis == .vertical ? Guide(axis: .vertical, position: 1 - $0.position) : $0 },
            primitives: composition.primitives.map {
                Primitive(kind: $0.kind, rect: CGRect(x: 1 - $0.rect.maxX, y: $0.rect.minY, width: $0.rect.width, height: $0.rect.height), tone: $0.tone)
            },
            dimensions: composition.dimensions.map { Dimension(label: $0.label, from: flip($0.from), to: flip($0.to)) }
        )
    }

    /// Lines of nothing in particular.
    private static let neutral = Composition(
        guides: guides(vertical: [0.20, 0.80], horizontal: [0.22, 0.78]),
        primitives: [
            shape(.bar, 0.20, 0.22, 0.40, 0.045, .soft),
            shape(.bar, 0.20, 0.33, 0.60, 0.025, .soft),
            shape(.bar, 0.20, 0.39, 0.54, 0.025, .soft),
            shape(.bar, 0.20, 0.45, 0.58, 0.025, .soft),
            shape(.block, 0.20, 0.54, 0.28, 0.20, .panel),
            shape(.block, 0.52, 0.54, 0.28, 0.20, .panel),
            shape(.bar, 0.20, 0.80, 0.34, 0.025, .soft),
            shape(.bar, 0.20, 0.85, 0.24, 0.025, .soft)
        ],
        dimensions: [dim("640", 0.20, 0.185, 0.80, 0.185), dim("24", 0.48, 0.64, 0.52, 0.64)]
    )

    private static let document = Composition(
        guides: guides(vertical: [0.27, 0.73], horizontal: [0.10, 0.90]),
        primitives: [
            shape(.block, 0.27, 0.06, 0.46, 0.90, .panel),
            shape(.bar, 0.32, 0.13, 0.26, 0.045, .accent),
            shape(.bar, 0.32, 0.24, 0.36, 0.02, .soft),
            shape(.bar, 0.32, 0.29, 0.36, 0.02, .soft),
            shape(.bar, 0.32, 0.34, 0.30, 0.02, .soft),
            shape(.bar, 0.32, 0.45, 0.18, 0.03, .soft),
            shape(.bar, 0.32, 0.53, 0.36, 0.02, .soft),
            shape(.bar, 0.32, 0.58, 0.34, 0.02, .soft),
            shape(.bar, 0.32, 0.63, 0.36, 0.02, .soft),
            shape(.image, 0.32, 0.71, 0.36, 0.19, .soft)
        ],
        dimensions: [dim("210", 0.27, 0.035, 0.73, 0.035), dim("297", 0.24, 0.06, 0.24, 0.96)]
    )

    private static let landing = Composition(
        guides: guides(vertical: [0.06, 0.54, 0.94], horizontal: [0.24, 0.56, 0.76]),
        primitives: [
            shape(.bar, 0.06, 0.07, 0.07, 0.025, .soft),
            shape(.bar, 0.52, 0.07, 0.07, 0.02, .soft),
            shape(.bar, 0.61, 0.07, 0.07, 0.02, .soft),
            shape(.bar, 0.70, 0.07, 0.07, 0.02, .soft),
            shape(.button, 0.84, 0.055, 0.10, 0.055, .accent),
            shape(.bar, 0.06, 0.24, 0.40, 0.045, .soft),
            shape(.bar, 0.06, 0.31, 0.32, 0.045, .soft),
            shape(.bar, 0.06, 0.43, 0.36, 0.02, .soft),
            shape(.bar, 0.06, 0.47, 0.30, 0.02, .soft),
            shape(.button, 0.06, 0.56, 0.14, 0.065, .accent),
            shape(.button, 0.22, 0.56, 0.12, 0.065, .outline),
            shape(.image, 0.54, 0.20, 0.40, 0.46, .soft),
            shape(.block, 0.06, 0.76, 0.28, 0.17, .panel),
            shape(.block, 0.36, 0.76, 0.28, 0.17, .panel),
            shape(.block, 0.66, 0.76, 0.28, 0.17, .panel)
        ],
        dimensions: [dim("1280", 0.54, 0.71, 0.94, 0.71), dim("24", 0.34, 0.85, 0.36, 0.85), dim("48", 0.97, 0.20, 0.97, 0.66)]
    )

    private static let slides = Composition(
        guides: guides(vertical: [0.05, 0.67, 0.74], horizontal: [0.12, 0.68]),
        primitives: [
            shape(.block, 0.05, 0.12, 0.62, 0.56, .panel),
            shape(.bar, 0.09, 0.22, 0.08, 0.02, .accent),
            shape(.bar, 0.09, 0.30, 0.38, 0.06, .soft),
            shape(.bar, 0.09, 0.40, 0.26, 0.03, .soft),
            shape(.circle, 0.56, 0.18, 0.075, 0.12, .soft),
            shape(.block, 0.74, 0.12, 0.21, 0.17, .soft),
            shape(.block, 0.74, 0.33, 0.21, 0.17, .soft),
            shape(.block, 0.74, 0.54, 0.21, 0.17, .soft),
            shape(.bar, 0.05, 0.76, 0.50, 0.025, .soft),
            shape(.bar, 0.05, 0.81, 0.40, 0.025, .soft),
            shape(.bar, 0.05, 0.86, 0.30, 0.025, .soft)
        ],
        dimensions: [dim("1920", 0.05, 0.715, 0.67, 0.715), dim("1080", 0.03, 0.12, 0.03, 0.68), dim("12", 0.67, 0.40, 0.74, 0.40)]
    )

    private static let dashboard = Composition(
        guides: guides(vertical: [0.04, 0.22, 0.94], horizontal: [0.08, 0.30, 0.78]),
        primitives: [
            shape(.block, 0.04, 0.08, 0.14, 0.84, .soft),
            shape(.bar, 0.06, 0.14, 0.10, 0.02, .soft),
            shape(.bar, 0.06, 0.20, 0.10, 0.02, .soft),
            shape(.bar, 0.06, 0.26, 0.08, 0.02, .soft),
            shape(.block, 0.22, 0.08, 0.17, 0.17, .panel),
            shape(.block, 0.41, 0.08, 0.17, 0.17, .accent),
            shape(.block, 0.60, 0.08, 0.17, 0.17, .panel),
            shape(.block, 0.79, 0.08, 0.15, 0.17, .panel),
            shape(.chart, 0.22, 0.30, 0.50, 0.40, .accent),
            shape(.circle, 0.77, 0.32, 0.15, 0.24, .soft),
            shape(.bar, 0.22, 0.78, 0.72, 0.03, .soft),
            shape(.bar, 0.22, 0.85, 0.72, 0.03, .soft),
            shape(.bar, 0.22, 0.92, 0.72, 0.03, .soft)
        ],
        dimensions: [dim("240", 0.04, 0.045, 0.18, 0.045), dim("16", 0.39, 0.165, 0.41, 0.165), dim("320", 0.20, 0.30, 0.20, 0.70)]
    )

    private static let phones = Composition(
        guides: guides(vertical: [0.07, 0.31, 0.69, 0.93], horizontal: [0.08, 0.92]),
        primitives: [0.07, 0.38, 0.69].enumerated().flatMap { index, x -> [Primitive] in
            [
                shape(.phone, x, 0.08, 0.24, 0.84, .panel),
                index == 1 ? shape(.circle, x + 0.05, 0.16, 0.14, 0.22, .soft) : shape(.image, x + 0.03, 0.16, 0.18, 0.22, .soft),
                shape(.bar, x + 0.03, 0.46, 0.16, 0.03, .soft),
                shape(.bar, x + 0.03, 0.52, 0.12, 0.02, .soft),
                shape(.button, x + 0.03, 0.80, 0.18, 0.07, index == 1 ? .outline : .accent)
            ]
        },
        dimensions: [dim("390", 0.07, 0.05, 0.31, 0.05), dim("844", 0.035, 0.08, 0.035, 0.92), dim("12", 0.31, 0.50, 0.38, 0.50)]
    )

    private static let poster = Composition(
        guides: guides(vertical: [0.20, 0.50, 0.80], horizontal: [0.41, 0.70]),
        primitives: [
            shape(.cube, 0.37, 0.20, 0.26, 0.42, .accent),
            shape(.ellipse, 0.26, 0.32, 0.48, 0.18, .outline),
            shape(.ellipse, 0.20, 0.24, 0.60, 0.34, .outline),
            shape(.circle, 0.72, 0.20, 0.05, 0.08, .soft),
            shape(.circle, 0.24, 0.46, 0.04, 0.065, .soft),
            shape(.bar, 0.34, 0.70, 0.32, 0.045, .soft),
            shape(.bar, 0.42, 0.78, 0.16, 0.025, .soft),
            shape(.bar, 0.40, 0.83, 0.20, 0.02, .soft),
            shape(.button, 0.43, 0.88, 0.14, 0.07, .accent),
            shape(.bar, 0.05, 0.12, 0.15, 0.02, .soft),
            shape(.bar, 0.05, 0.17, 0.12, 0.02, .soft),
            shape(.bar, 0.05, 0.22, 0.14, 0.02, .soft)
        ],
        dimensions: [dim("360", 0.20, 0.64, 0.80, 0.64), dim("45", 0.33, 0.20, 0.33, 0.62), dim("8", 0.34, 0.855, 0.66, 0.855)]
    )
}

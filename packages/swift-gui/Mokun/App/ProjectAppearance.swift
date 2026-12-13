// ProjectAppearance.swift
// Bundled Phosphor icon set + a soft color palette for personalizing chat projects.
//
// The Phosphor regular font (MIT) ships in Resources/Fonts/Phosphor.ttf and is
// registered into the process font table at launch. Icons are rendered as glyphs
// via their Private-Use-Area codepoints (generated from the official Phosphor CSS,
// so the mapping is exact). The color palette mirrors Mokun's warm sand/amber theme.

import SwiftUI
import AppKit
import CoreText
import Synchronization

// MARK: - Font registration

enum ProjectAppearance {
    static let fontFamily = "Phosphor"
    private static let didRegister = Mutex(false)

    /// Register the bundled Phosphor font into the process. Safe to call repeatedly.
    static func registerPhosphorFont() {
        let shouldRegister = didRegister.withLock { flag -> Bool in
            if flag { return false }
            flag = true
            return true
        }
        guard shouldRegister else { return }
        guard let url = locatePhosphorFont() else { return }
        var error: Unmanaged<CFError>?
        // .process scope keeps the font private to this app and avoids polluting
        // the user font book. Ignore the "already registered" error on relaunch.
        CTFontManagerRegisterFontsForURL(url as CFURL, .process, &error)
    }

    private static func locatePhosphorFont() -> URL? {
        let viaBundle = [
            Bundle.main.url(forResource: "Phosphor", withExtension: "ttf", subdirectory: "Resources/Fonts"),
            Bundle.main.url(forResource: "Phosphor", withExtension: "ttf", subdirectory: "Fonts"),
            Bundle.main.url(forResource: "Phosphor", withExtension: "ttf")
        ].compactMap { $0 }.first
        if let viaBundle { return viaBundle }

        // Folder-reference bundling nests the tree under Contents/Resources/Resources.
        guard let resources = Bundle.main.resourceURL else { return nil }
        for relative in ["Resources/Fonts/Phosphor.ttf", "Fonts/Phosphor.ttf", "Phosphor.ttf"] {
            let candidate = resources.appendingPathComponent(relative)
            if FileManager.default.fileExists(atPath: candidate.path) { return candidate }
        }
        return nil
    }
}

// MARK: - Icon catalog

struct PhosphorIcon: Identifiable, Equatable {
    let id: String
    let label: String
    let scalar: UInt32
}

enum PhosphorIcons {
    static let defaultId = "folder"
    /// Unset shared chat space.
    static let sharedChatFallbackId = "chat-circle"

    /// Persist `project.icon`; chrome should render this. Shared chat without a
    /// chosen icon stays `chat-circle` instead of the folder catalog default.
    static func displayId(for project: ChatProject) -> String? {
        if let icon = project.icon?.trimmingCharacters(in: .whitespacesAndNewlines), !icon.isEmpty {
            return icon
        }
        return project.isSharedChatSpace ? sharedChatFallbackId : nil
    }

    /// Curated subset of Phosphor regular. Codepoints generated from the official
    /// @phosphor-icons/web style.css, so they match the bundled Phosphor.ttf exactly.
    static let catalog: [PhosphorIcon] = [
        PhosphorIcon(id: "folder", label: String(localized: "Folder", comment: "Project icon name"), scalar: 0xe24a),
        PhosphorIcon(id: "folder-open", label: String(localized: "Folder Open", comment: "Project icon name"), scalar: 0xe256),
        PhosphorIcon(id: "rocket-launch", label: String(localized: "Rocket", comment: "Project icon name"), scalar: 0xe3fe),
        PhosphorIcon(id: "briefcase", label: String(localized: "Briefcase", comment: "Project icon name"), scalar: 0xe0ee),
        PhosphorIcon(id: "book-open", label: String(localized: "Book", comment: "Project icon name"), scalar: 0xe0e6),
        PhosphorIcon(id: "notebook", label: String(localized: "Notebook", comment: "Project icon name"), scalar: 0xe34e),
        PhosphorIcon(id: "note-pencil", label: String(localized: "Notes", comment: "Project icon name"), scalar: 0xe34c),
        PhosphorIcon(id: "file-text", label: String(localized: "Document", comment: "Project icon name"), scalar: 0xe23a),
        PhosphorIcon(id: "code", label: String(localized: "Code", comment: "Project icon name"), scalar: 0xe1bc),
        PhosphorIcon(id: "terminal-window", label: String(localized: "Terminal", comment: "Project icon name"), scalar: 0xeae8),
        PhosphorIcon(id: "bug", label: String(localized: "Bug", comment: "Project icon name"), scalar: 0xe5f4),
        PhosphorIcon(id: "gear", label: String(localized: "Gear", comment: "Project icon name"), scalar: 0xe270),
        PhosphorIcon(id: "wrench", label: String(localized: "Wrench", comment: "Project icon name"), scalar: 0xe5d4),
        PhosphorIcon(id: "flask", label: String(localized: "Flask", comment: "Project icon name"), scalar: 0xe79e),
        PhosphorIcon(id: "lightbulb", label: String(localized: "Idea", comment: "Project icon name"), scalar: 0xe2dc),
        PhosphorIcon(id: "brain", label: String(localized: "Brain", comment: "Project icon name"), scalar: 0xe74e),
        PhosphorIcon(id: "sparkle", label: String(localized: "Sparkle", comment: "Project icon name"), scalar: 0xe6a2),
        PhosphorIcon(id: "star", label: String(localized: "Star", comment: "Project icon name"), scalar: 0xe46a),
        PhosphorIcon(id: "heart", label: String(localized: "Heart", comment: "Project icon name"), scalar: 0xe2a8),
        PhosphorIcon(id: "palette", label: String(localized: "Palette", comment: "Project icon name"), scalar: 0xe6c8),
        PhosphorIcon(id: "paint-brush", label: String(localized: "Paint Brush", comment: "Project icon name"), scalar: 0xe6f0),
        PhosphorIcon(id: "camera", label: String(localized: "Camera", comment: "Project icon name"), scalar: 0xe10e),
        PhosphorIcon(id: "image", label: String(localized: "Image", comment: "Project icon name"), scalar: 0xe2ca),
        PhosphorIcon(id: "music-notes", label: String(localized: "Music", comment: "Project icon name"), scalar: 0xe340),
        PhosphorIcon(id: "video", label: String(localized: "Video", comment: "Project icon name"), scalar: 0xe740),
        PhosphorIcon(id: "chart-bar", label: String(localized: "Bar Chart", comment: "Project icon name"), scalar: 0xe150),
        PhosphorIcon(id: "chart-line-up", label: String(localized: "Line Chart", comment: "Project icon name"), scalar: 0xe156),
        PhosphorIcon(id: "presentation-chart", label: String(localized: "Presentation", comment: "Project icon name"), scalar: 0xe656),
        PhosphorIcon(id: "table", label: String(localized: "Table", comment: "Project icon name"), scalar: 0xe476),
        PhosphorIcon(id: "database", label: String(localized: "Database", comment: "Project icon name"), scalar: 0xe1de),
        PhosphorIcon(id: "globe", label: String(localized: "Globe", comment: "Project icon name"), scalar: 0xe288),
        PhosphorIcon(id: "planet", label: String(localized: "Planet", comment: "Project icon name"), scalar: 0xe652),
        PhosphorIcon(id: "compass", label: String(localized: "Compass", comment: "Project icon name"), scalar: 0xe1c8),
        PhosphorIcon(id: "map-pin", label: String(localized: "Map Pin", comment: "Project icon name"), scalar: 0xe316),
        PhosphorIcon(id: "airplane-tilt", label: String(localized: "Travel", comment: "Project icon name"), scalar: 0xe5d6),
        PhosphorIcon(id: "house", label: String(localized: "House", comment: "Project icon name"), scalar: 0xe2c2),
        PhosphorIcon(id: "buildings", label: String(localized: "Buildings", comment: "Project icon name"), scalar: 0xe102),
        PhosphorIcon(id: "shopping-cart", label: String(localized: "Shopping", comment: "Project icon name"), scalar: 0xe41e),
        PhosphorIcon(id: "currency-dollar", label: String(localized: "Money", comment: "Project icon name"), scalar: 0xe550),
        PhosphorIcon(id: "calendar", label: String(localized: "Calendar", comment: "Project icon name"), scalar: 0xe108),
        PhosphorIcon(id: "clock", label: String(localized: "Clock", comment: "Project icon name"), scalar: 0xe19a),
        PhosphorIcon(id: "target", label: String(localized: "Target", comment: "Project icon name"), scalar: 0xe47c),
        PhosphorIcon(id: "flag", label: String(localized: "Flag", comment: "Project icon name"), scalar: 0xe244),
        PhosphorIcon(id: "trophy", label: String(localized: "Trophy", comment: "Project icon name"), scalar: 0xe67e),
        PhosphorIcon(id: "graduation-cap", label: String(localized: "Education", comment: "Project icon name"), scalar: 0xe62c),
        PhosphorIcon(id: "chat-circle", label: String(localized: "Chat", comment: "Project icon name"), scalar: 0xe168),
        PhosphorIcon(id: "envelope", label: String(localized: "Mail", comment: "Project icon name"), scalar: 0xe214),
        PhosphorIcon(id: "users", label: String(localized: "Team", comment: "Project icon name"), scalar: 0xe4d6),
        PhosphorIcon(id: "shield-check", label: String(localized: "Shield", comment: "Project icon name"), scalar: 0xe40c),
        PhosphorIcon(id: "leaf", label: String(localized: "Leaf", comment: "Project icon name"), scalar: 0xe2da),
        PhosphorIcon(id: "tree", label: String(localized: "Tree", comment: "Project icon name"), scalar: 0xe6da),
        PhosphorIcon(id: "sun", label: String(localized: "Sun", comment: "Project icon name"), scalar: 0xe472),
        PhosphorIcon(id: "moon", label: String(localized: "Moon", comment: "Project icon name"), scalar: 0xe330),
        PhosphorIcon(id: "fire", label: String(localized: "Fire", comment: "Project icon name"), scalar: 0xe242),
        PhosphorIcon(id: "lightning", label: String(localized: "Lightning", comment: "Project icon name"), scalar: 0xe2de),
        PhosphorIcon(id: "atom", label: String(localized: "Atom", comment: "Project icon name"), scalar: 0xe5e4),
        PhosphorIcon(id: "robot", label: String(localized: "Robot", comment: "Project icon name"), scalar: 0xe762),
        PhosphorIcon(id: "game-controller", label: String(localized: "Game", comment: "Project icon name"), scalar: 0xe26e),
        PhosphorIcon(id: "puzzle-piece", label: String(localized: "Puzzle", comment: "Project icon name"), scalar: 0xe596),
        PhosphorIcon(id: "gift", label: String(localized: "Gift", comment: "Project icon name"), scalar: 0xe276),
        PhosphorIcon(id: "coffee", label: String(localized: "Coffee", comment: "Project icon name"), scalar: 0xe1c2),
        PhosphorIcon(id: "magnifying-glass", label: String(localized: "Search", comment: "Project icon name"), scalar: 0xe30c),
        PhosphorIcon(id: "tag", label: String(localized: "Tag", comment: "Project icon name"), scalar: 0xe478),
        PhosphorIcon(id: "bookmark-simple", label: String(localized: "Bookmark", comment: "Project icon name"), scalar: 0xe0ea),
        PhosphorIcon(id: "pencil-simple", label: String(localized: "Pencil", comment: "Project icon name"), scalar: 0xe3b4),
        PhosphorIcon(id: "microphone", label: String(localized: "Microphone", comment: "Project icon name"), scalar: 0xe326)
    ]

    private static let byId: [String: PhosphorIcon] =
        catalog.reduce(into: [String: PhosphorIcon]()) { $0[$1.id] = $1 }

    /// Resolve an icon id to a catalog entry, falling back to the default folder icon.
    static func resolve(_ id: String?) -> PhosphorIcon {
        if let id, let match = byId[id] { return match }
        return byId[defaultId] ?? catalog[0]
    }
}

/// Renders a single Phosphor glyph from the bundled font.
struct PhosphorGlyph: View {
    let scalar: UInt32
    var size: CGFloat = 16

    var body: some View {
        Text(glyph)
            .font(.custom(ProjectAppearance.fontFamily, size: size))
            // The font's line box is exactly one em (ascent 960 + descent 64 of 1024), so the glyph box is the frame.
            .frame(width: size, height: size, alignment: .center)
    }

    private var glyph: String {
        guard let scalarValue = UnicodeScalar(scalar) else { return "" }
        return String(scalarValue)
    }
}

// MARK: - Soft color palette

struct ProjectColor: Identifiable, Equatable {
    let id: String
    let label: String
    fileprivate let light: NSColor
    fileprivate let dark: NSColor

    var color: Color {
        Color(nsColor: NSColor(name: nil) { $0.mokunIsDarkMode ? dark : light })
    }

    static func == (lhs: ProjectColor, rhs: ProjectColor) -> Bool { lhs.id == rhs.id }
}

enum ProjectPalette {
    static let defaultId = "amber"

    /// Soft, slightly desaturated hues tuned to sit calmly on Mokun's warm theme.
    static let colors: [ProjectColor] = [
        ProjectColor(id: "amber", label: String(localized: "Amber", comment: "Project color name"),
                     light: srgb(0.941, 0.545, 0.259), dark: srgb(0.969, 0.627, 0.400)),
        ProjectColor(id: "terracotta", label: String(localized: "Terracotta", comment: "Project color name"),
                     light: srgb(0.804, 0.420, 0.330), dark: srgb(0.882, 0.556, 0.470)),
        ProjectColor(id: "rose", label: String(localized: "Rose", comment: "Project color name"),
                     light: srgb(0.784, 0.404, 0.486), dark: srgb(0.874, 0.560, 0.628)),
        ProjectColor(id: "plum", label: String(localized: "Plum", comment: "Project color name"),
                     light: srgb(0.580, 0.424, 0.664), dark: srgb(0.724, 0.572, 0.808)),
        ProjectColor(id: "indigo", label: String(localized: "Indigo", comment: "Project color name"),
                     light: srgb(0.404, 0.462, 0.742), dark: srgb(0.566, 0.624, 0.864)),
        ProjectColor(id: "teal", label: String(localized: "Teal", comment: "Project color name"),
                     light: srgb(0.231, 0.580, 0.560), dark: srgb(0.404, 0.742, 0.704)),
        ProjectColor(id: "sage", label: String(localized: "Sage", comment: "Project color name"),
                     light: srgb(0.451, 0.604, 0.400), dark: srgb(0.584, 0.744, 0.520)),
        ProjectColor(id: "slate", label: String(localized: "Slate", comment: "Project color name"),
                     light: srgb(0.451, 0.482, 0.524), dark: srgb(0.620, 0.660, 0.704))
    ]

    private static let byId: [String: ProjectColor] =
        colors.reduce(into: [String: ProjectColor]()) { $0[$1.id] = $1 }

    /// Resolve a color id, falling back to the theme accent (amber).
    static func resolve(_ id: String?) -> ProjectColor {
        if let id, let match = byId[id] { return match }
        return byId[defaultId] ?? colors[0]
    }

    private static func srgb(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> NSColor {
        NSColor(srgbRed: r, green: g, blue: b, alpha: 1)
    }
}

// MARK: - Reusable badge

/// A rounded tile showing a project's chosen Phosphor icon over its chosen color.
struct ProjectIconBadge: View {
    let iconId: String?
    let colorId: String?
    var size: CGFloat = 34
    var glyphSize: CGFloat = 16
    var emphasized: Bool = false

    var body: some View {
        let palette = ProjectPalette.resolve(colorId)
        let icon = PhosphorIcons.resolve(iconId)
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
                .fill(palette.color.opacity(emphasized ? 0.22 : 0.14))
            PhosphorGlyph(scalar: icon.scalar, size: glyphSize)
                .foregroundStyle(palette.color)
        }
        .frame(width: size, height: size)
    }
}

extension ProjectAppearance {
    /// Rasterize a project badge into a non-template `NSImage`. SwiftUI `Menu`/
    /// `MenuBarExtra` render icons as template images and strip `.foregroundStyle`
    /// color, so colored menu icons must be pre-baked with `isTemplate = false`.
    @MainActor
    static func badgeImage(iconId: String?, colorId: String?, size: CGFloat = 16) -> NSImage? {
        let badge = ProjectIconBadge(
            iconId: iconId,
            colorId: colorId,
            size: size,
            glyphSize: size * 0.66,
            emphasized: true
        )
        let renderer = ImageRenderer(content: badge)
        renderer.scale = NSScreen.main?.backingScaleFactor ?? 2
        guard let image = renderer.nsImage else { return nil }
        image.isTemplate = false
        return image
    }
}

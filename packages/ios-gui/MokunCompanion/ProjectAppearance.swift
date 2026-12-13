import SwiftUI

/// Maps a chat project's stored Phosphor icon id + palette color id (from the
/// Mac manifest) to an SF Symbol + Color for the phone. The palette mirrors the
/// Mac's `ProjectPalette` sRGB values exactly; the icon map covers the bundled
/// Phosphor set (folder fallback for anything unmapped).
enum ProjectAppearance {
    /// Palette color ids in the Mac's order (for the picker).
    static let colorIds = ["amber", "terracotta", "rose", "plum", "indigo", "teal", "sage", "slate"]

    /// A curated subset of the Phosphor set for the icon picker (all map to SF).
    static let iconIds = [
        "folder", "rocket-launch", "briefcase", "book-open", "note-pencil", "file-text",
        "code", "flask", "lightbulb", "brain", "sparkle", "star", "heart", "chart-bar",
        "chart-line-up", "target", "flag", "trophy", "graduation-cap", "airplane-tilt",
        "house", "shopping-cart", "calendar", "leaf", "fire", "atom", "game-controller", "gift"
    ]

    static func color(_ id: String?) -> Color {
        switch id {
        case "amber":       return dyn((0.741, 0.478, 0.178), (0.886, 0.572, 0.321))
        case "terracotta":  return dyn((0.804, 0.420, 0.330), (0.882, 0.556, 0.470))
        case "rose":        return dyn((0.784, 0.404, 0.486), (0.874, 0.560, 0.628))
        case "plum":        return dyn((0.580, 0.424, 0.664), (0.724, 0.572, 0.808))
        case "indigo":      return dyn((0.404, 0.462, 0.742), (0.566, 0.624, 0.864))
        case "teal":        return dyn((0.231, 0.580, 0.560), (0.404, 0.742, 0.704))
        case "sage":        return dyn((0.451, 0.604, 0.400), (0.584, 0.744, 0.520))
        case "slate":       return dyn((0.451, 0.482, 0.524), (0.620, 0.660, 0.704))
        default:            return CompanionTheme.inkSecondary
        }
    }

    /// SF Symbol closest to the Mac's Phosphor id. Folder is the default.
    static func symbol(_ id: String?) -> String {
        switch id {
        case "folder":              return "folder"
        case "folder-open":         return "folder"
        case "rocket-launch":       return "paperplane"
        case "briefcase":           return "briefcase"
        case "book-open":           return "book"
        case "notebook":            return "notebook"
        case "note-pencil":         return "square.and.pencil"
        case "file-text":           return "doc.text"
        case "code":                return "chevron.left.forwardslash.chevron.right"
        case "terminal-window":     return "terminal"
        case "bug":                 return "ladybug"
        case "gear":                return "gearshape"
        case "wrench":              return "wrench.and.screwdriver"
        case "flask":               return "flask"
        case "lightbulb":           return "lightbulb"
        case "brain":               return "brain.head.profile"
        case "sparkle", "sparkles": return "sparkles"
        case "star":                return "star"
        case "heart":               return "heart"
        case "palette":             return "paintpalette"
        case "paint-brush":         return "paintbrush"
        case "camera":              return "camera"
        case "image":               return "photo"
        case "music-notes":         return "music.note"
        case "video":               return "video"
        case "chart-bar":           return "chart.bar"
        case "chart-line-up":       return "chart.line.uptrend.xyaxis"
        case "presentation-chart":  return "chart.bar.doc.horizontal"
        case "table":               return "tablecells"
        case "database":            return "cylinder.split.1x2"
        case "globe":               return "globe"
        case "planet":              return "globe.americas"
        case "compass":             return "safari"
        case "map-pin":             return "mappin"
        case "airplane-tilt":       return "airplane"
        case "house":               return "house"
        case "buildings":           return "building.2"
        case "shopping-cart":       return "cart"
        case "currency-dollar":     return "dollarsign.circle"
        case "calendar":            return "calendar"
        case "clock":               return "clock"
        case "target":              return "target"
        case "flag":                return "flag"
        case "trophy":              return "trophy"
        case "graduation-cap":      return "graduationcap"
        case "chat-circle":         return "bubble.left"
        case "envelope":            return "envelope"
        case "users":               return "person.2"
        case "shield-check":        return "checkmark.shield"
        case "leaf":                return "leaf"
        case "tree":                return "tree"
        case "sun":                 return "sun.max"
        case "moon":                return "moon"
        case "fire":                return "flame"
        case "lightning":           return "bolt"
        case "atom":                return "atom"
        case "robot":               return "cpu"
        case "game-controller":     return "gamecontroller"
        case "puzzle-piece":        return "puzzlepiece"
        case "gift":                return "gift"
        default:                    return "folder"
        }
    }

    /// Spoken name of a palette color for the picker.
    static func colorName(_ id: String) -> String {
        switch id {
        case "amber": return String(localized: "Amber", comment: "Project color name (VoiceOver)")
        case "terracotta": return String(localized: "Terracotta", comment: "Project color name (VoiceOver)")
        case "rose": return String(localized: "Rose", comment: "Project color name (VoiceOver)")
        case "plum": return String(localized: "Plum", comment: "Project color name (VoiceOver)")
        case "indigo": return String(localized: "Indigo", comment: "Project color name (VoiceOver)")
        case "teal": return String(localized: "Teal", comment: "Project color name (VoiceOver)")
        case "sage": return String(localized: "Sage", comment: "Project color name (VoiceOver)")
        case "slate": return String(localized: "Slate", comment: "Project color name (VoiceOver)")
        default: return id
        }
    }

    /// Spoken name of a project icon for the picker.
    static func iconName(_ id: String) -> String {
        switch id {
        case "folder": return String(localized: "Folder", comment: "Project icon name (VoiceOver)")
        case "rocket-launch": return String(localized: "Rocket", comment: "Project icon name (VoiceOver)")
        case "briefcase": return String(localized: "Briefcase", comment: "Project icon name (VoiceOver)")
        case "book-open": return String(localized: "Open book", comment: "Project icon name (VoiceOver)")
        case "note-pencil": return String(localized: "Note", comment: "Project icon name (VoiceOver)")
        case "file-text": return String(localized: "Document", comment: "Project icon name (VoiceOver)")
        case "code": return String(localized: "Code", comment: "Project icon name (VoiceOver)")
        case "flask": return String(localized: "Lab flask", comment: "Project icon name (VoiceOver)")
        case "lightbulb": return String(localized: "Light bulb", comment: "Project icon name (VoiceOver)")
        case "brain": return String(localized: "Brain", comment: "Project icon name (VoiceOver)")
        case "sparkle": return String(localized: "Sparkle", comment: "Project icon name (VoiceOver)")
        case "star": return String(localized: "Star", comment: "Project icon name (VoiceOver)")
        case "heart": return String(localized: "Heart", comment: "Project icon name (VoiceOver)")
        case "chart-bar": return String(localized: "Bar chart", comment: "Project icon name (VoiceOver)")
        case "chart-line-up": return String(localized: "Rising chart", comment: "Project icon name (VoiceOver)")
        case "target": return String(localized: "Target", comment: "Project icon name (VoiceOver)")
        case "flag": return String(localized: "Flag", comment: "Project icon name (VoiceOver)")
        case "trophy": return String(localized: "Trophy", comment: "Project icon name (VoiceOver)")
        case "graduation-cap": return String(localized: "Graduation cap", comment: "Project icon name (VoiceOver)")
        case "airplane-tilt": return String(localized: "Airplane", comment: "Project icon name (VoiceOver)")
        case "house": return String(localized: "House", comment: "Project icon name (VoiceOver)")
        case "shopping-cart": return String(localized: "Shopping cart", comment: "Project icon name (VoiceOver)")
        case "calendar": return String(localized: "Calendar", comment: "Project icon name (VoiceOver)")
        case "leaf": return String(localized: "Leaf", comment: "Project icon name (VoiceOver)")
        case "fire": return String(localized: "Flame", comment: "Project icon name (VoiceOver)")
        case "atom": return String(localized: "Atom", comment: "Project icon name (VoiceOver)")
        case "game-controller": return String(localized: "Game controller", comment: "Project icon name (VoiceOver)")
        case "gift": return String(localized: "Gift", comment: "Project icon name (VoiceOver)")
        default: return id
        }
    }

    private static func dyn(
        _ light: (CGFloat, CGFloat, CGFloat),
        _ dark: (CGFloat, CGFloat, CGFloat)
    ) -> Color {
        Color(uiColor: UIColor { traits in
            let c = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: c.0, green: c.1, blue: c.2, alpha: 1)
        })
    }
}

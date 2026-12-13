import Foundation

/// The Library's type families, derived from the one file-kind table (`ArtifactFileKind`, the Canvas renderer's
/// input) plus the manifest's spec kind for HTML — no extension table of its own. Mac and Companion read this;
/// Tauri `features/library/library-model.ts` maps identically.
public enum LibraryCategory: String, CaseIterable, Identifiable, Sendable {
    case documents
    case presentations
    case spreadsheets
    case dashboards
    case images
    case webPages
    /// Everything else; only listed under "All".
    case other

    public var id: String { rawValue }

    /// The chips, in order (`other` has none).
    public static let chips: [LibraryCategory] = [.documents, .presentations, .spreadsheets, .dashboards, .images, .webPages]

    public var title: String {
        switch self {
        case .documents: return String(localized: "Documents", bundle: .module)
        case .presentations: return String(localized: "Presentations", bundle: .module)
        case .spreadsheets: return String(localized: "Spreadsheets", bundle: .module)
        case .dashboards: return String(localized: "Dashboards", bundle: .module)
        case .images: return String(localized: "Images", bundle: .module)
        case .webPages: return String(localized: "Web pages", bundle: .module)
        case .other: return String(localized: "Other", bundle: .module)
        }
    }

    public static func of(path: String, specKind: String?) -> LibraryCategory {
        switch ArtifactFileKind.forPath(path) {
        case .html: return specKind == "dashboard" ? .dashboards : .webPages
        case .image: return .images
        case .presentation: return .presentations
        case .spreadsheet: return .spreadsheets
        case .document, .pdf, .text: return .documents
        default: return .other
        }
    }

    /// Chips worth showing: the chip categories that occur in `categories`, in chip order.
    public static func present(in categories: [LibraryCategory]) -> [LibraryCategory] {
        let present = Set(categories)
        return chips.filter(present.contains)
    }
}

/// Which files a Library list shows: all, the ones saved to the project, the ones every chat knows (In context),
/// or those only in their chat.
public enum ProjectFilesFilter: String, CaseIterable, Identifiable, Sendable {
    case all
    case kept
    case fromChats
    case inContext

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .all: return String(localized: "All", bundle: .module)
        case .kept: return String(localized: "In project", bundle: .module)
        case .inContext: return String(localized: "In context", bundle: .module)
        case .fromChats: return String(localized: "Only in a chat", bundle: .module)
        }
    }

    /// The chips worth showing: All, the selected one and every filter that has files.
    public static func visible(counts: LibraryFileCounts, selected: ProjectFilesFilter) -> [ProjectFilesFilter] {
        allCases.filter { $0 == .all || $0 == selected || counts.count($0) > 0 }
    }
}

/// How many files each `ProjectFilesFilter` chip stands for.
public struct LibraryFileCounts: Equatable, Sendable {
    public var all: Int
    public var kept: Int
    public var fromChats: Int
    public var inContext: Int

    public init(all: Int = 0, kept: Int = 0, fromChats: Int = 0, inContext: Int = 0) {
        self.all = all
        self.kept = kept
        self.fromChats = fromChats
        self.inContext = inContext
    }

    public func count(_ filter: ProjectFilesFilter) -> Int {
        switch filter {
        case .all: return all
        case .kept: return kept
        case .inContext: return inContext
        case .fromChats: return fromChats
        }
    }
}

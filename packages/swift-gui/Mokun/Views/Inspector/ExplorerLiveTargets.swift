import MokunGUIKit
import SwiftUI

/// How Mokun touches a file right now.
enum LiveFileAccess: Equatable {
    case reading
    case writing
}

/// What a row shows for the live turn: the file itself, or a folder around it.
enum ExplorerLiveMark: Equatable {
    case target(LiveFileAccess)
    case inside

    var help: String {
        switch self {
        case .target(.reading): return String(localized: "Mokun is reading this file")
        case .target(.writing): return String(localized: "Mokun is writing this file")
        case .inside: return String(localized: "Mokun is working on a file in this folder")
        }
    }
}

/// The files the running turn's steps read or write, relative to the folder the
/// tree shows. Derived once per live-turn change and handed down as a value, so
/// rows never observe the live turn themselves.
struct ExplorerLiveTargets: Equatable {
    private(set) var files: [String: LiveFileAccess] = [:]
    private(set) var folders: Set<String> = []

    static let none = ExplorerLiveTargets()

    init() {}

    init(files: [String: LiveFileAccess]) {
        self.files = files
        for path in files.keys { folders.formUnion(ExplorerTreeModel.ancestors(of: path)) }
    }

    /// Running steps only (a settled step has dropped its `resolvedPath`), and
    /// only files inside `root`. Reading vs writing is the runtime's
    /// `resolvedAccess`; without it the step counts as reading.
    static func derive(steps: [TurnStepSnapshot], root: String) -> ExplorerLiveTargets {
        var files: [String: LiveFileAccess] = [:]
        for step in steps where step.phase == .running {
            guard let absolute = step.resolvedPath,
                  let relative = ExplorerTreeModel.relativePath(of: absolute, under: root) else { continue }
            let access: LiveFileAccess = step.resolvedAccess == "write" ? .writing : .reading
            if files[relative] != .writing { files[relative] = access }
        }
        return files.isEmpty ? .none : ExplorerLiveTargets(files: files)
    }

    func mark(for path: String) -> ExplorerLiveMark? {
        if let access = files[path] { return .target(access) }
        return folders.contains(path) ? .inside : nil
    }
}

/// Pulsing accent dot in a row's trailing slot. A folder around the file gets
/// a quiet static one; Reduce Motion keeps the pulsing dot still.
struct ExplorerLiveDot: View {
    let mark: ExplorerLiveMark

    @State private var dimmed = false

    var body: some View {
        let isTarget = mark != .inside
        Circle()
            .fill(MokunTheme.accent)
            .frame(width: isTarget ? 7 : 5, height: isTarget ? 7 : 5)
            .opacity(isTarget ? (dimmed ? 0.3 : 1) : 0.5)
            .animation(isTarget ? MokunMotion.pulse : nil, value: dimmed)
            .task(id: mark) { dimmed = isTarget && MokunMotion.isEnabled }
            .padding(.horizontal, 2)
            .help(mark.help)
            .accessibilityLabel(mark.help)
    }
}

/// Zero-size reader of the displayed chat's live turn. It is the only view of
/// the Folder tab that observes the turn: the tree reads the derived value.
struct ExplorerLiveTargetFeed: View {
    let root: String?
    @Binding var targets: ExplorerLiveTargets

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let derived = root.map {
            ExplorerLiveTargets.derive(steps: apiService.liveTurn.presentation?.steps ?? [], root: $0)
        } ?? .none
        Color.clear
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            .onChange(of: derived, initial: true) { _, next in targets = next }
            .onDisappear { targets = .none }
    }
}

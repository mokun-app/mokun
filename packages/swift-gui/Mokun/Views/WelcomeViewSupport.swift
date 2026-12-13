import MokunGUIKit
import SwiftUI

// MARK: - Recent list

/// One row of the start screen's recent list: a code folder, a chat project
/// or a design project, newest first across all three spaces.
struct WelcomeRecentEntry: Identifiable, Equatable {
    enum Target: Equatable {
        case folder(id: UUID, path: String)
        case chatProject(id: String)
    }

    let id: String
    let surface: ClientSurface
    let name: String
    let detail: String
    let date: Date
    let target: Target

    /// Folders from `RecentProjectsStore`, projects from the chat project index
    /// (read from disk, so this works before a runtime is up). Projects never
    /// opened or edited carry no date and stay out.
    static func merged(
        folders: [RecentProjectsStore.RecentProject],
        projects: [ChatProject],
        limit: Int = 6
    ) -> [WelcomeRecentEntry] {
        let folderEntries = folders.map { folder in
            WelcomeRecentEntry(
                id: "folder:\(folder.id.uuidString)",
                surface: .code,
                name: folder.name,
                detail: (folder.path as NSString).abbreviatingWithTildeInPath,
                date: folder.lastOpened,
                target: .folder(id: folder.id, path: folder.path)
            )
        }
        let projectEntries = projects.compactMap { project -> WelcomeRecentEntry? in
            // The index mixes units: `lastViewedAt` is ms, `updatedAt` seconds
            // (runtime `chat-project-index.ts` `nowSeconds`).
            let date = project.lastViewedAt.map { Date(timeIntervalSince1970: $0 / 1_000) }
                ?? (project.updatedAt > 0 ? Date(timeIntervalSince1970: project.updatedAt) : nil)
            guard let date else { return nil }
            let surface: ClientSurface = project.design == nil ? .chat : .design
            return WelcomeRecentEntry(
                id: "project:\(project.id)",
                surface: surface,
                name: project.name,
                detail: surface.label,
                date: date,
                target: .chatProject(id: project.id)
            )
        }
        return (folderEntries + projectEntries)
            .sorted { $0.date > $1.date }
            .prefix(limit)
            .map { $0 }
    }
}

// MARK: - Launching into a tab

extension DesignTabStore {
    /// The tab the window last showed, read before a store exists (the start
    /// screen marks it as the space used last).
    static func rememberedSurface(mode: MokunSurfaceMode, defaults: UserDefaults = .standard) -> ClientSurface {
        ClientSurface.of(mode: mode, designTab: defaults.bool(forKey: MokunDefaultsKey.designTab))
    }

    /// The start screen picks the tab the window opens on; for Design also
    /// the project — nil opens the Design start page, not the last design.
    /// The store reads both when the shell appears; later it keeps the open design itself.
    static func prepareLaunch(_ surface: ClientSurface, designProjectId: String? = nil, defaults: UserDefaults = .standard) {
        defaults.set(surface == .design, forKey: MokunDefaultsKey.designTab)
        guard surface == .design else { return }
        if let designProjectId {
            defaults.set(designProjectId, forKey: MokunDefaultsKey.designOpenProject)
        } else {
            defaults.removeObject(forKey: MokunDefaultsKey.designOpenProject)
        }
    }
}

// MARK: - Space card

/// One of the three spaces (Code / Chat / Design), equal in weight: a small
/// drawn miniature of the space on a soft apricot wash, then title and one
/// line. The space used last carries the accent rim and answers Return;
/// hover lifts the card and its miniature.
struct WelcomeSpaceCard: View {
    let surface: ClientSurface
    let subtitle: String
    let isLastUsed: Bool
    let isLaunching: Bool
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.emptyCard, style: .continuous)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                WelcomeSpaceArt(surface: surface, isLifted: isHovered)
                    .frame(maxWidth: .infinity)
                    .frame(height: 112)
                    .background(
                        LinearGradient(
                            colors: [MokunTheme.accentFill.opacity(isHovered ? 0.34 : 0.26), MokunTheme.accentFill.opacity(MokunOpacity.hoverFill)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(surface.label)
                            .mokunText(.heading)
                            .foregroundStyle(MokunTheme.ink)
                        Spacer(minLength: 8)
                        if isLaunching {
                            MokunSpinner()
                        } else if isLastUsed {
                            Text("Last used")
                                .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(MokunTheme.panelMuted))
                        }
                    }
                    Text(subtitle)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, 8)
                .padding(.top, 14)
                .padding(.bottom, 8)
            }
            .padding(8)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(shape.fill(MokunTheme.panelBackground))
            .overlay(
                shape.strokeBorder(
                    isLastUsed ? MokunTheme.accentFill : (isHovered ? MokunTheme.border : MokunTheme.borderSoft),
                    lineWidth: isLastUsed ? 1.5 : 1
                )
            )
            .shadow(color: MokunTheme.shadowInk.opacity(isHovered ? 0.10 : 0.04), radius: isHovered ? 16 : 6, y: isHovered ? 8 : 3)
            .offset(y: isHovered ? -2 : 0)
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .modifier(DefaultActionIf(isOn: isLastUsed))
        .onHover { hovering in withAnimation(MokunMotion.standard) { isHovered = hovering } }
        .accessibilityLabel(
            isLastUsed
                ? String(localized: "\(surface.label): \(subtitle), last used")
                : "\(surface.label): \(subtitle)"
        )
    }
}

private struct DefaultActionIf: ViewModifier {
    let isOn: Bool
    func body(content: Content) -> some View {
        if isOn { content.keyboardShortcut(.defaultAction) } else { content }
    }
}

/// The miniature of a space, drawn from shapes in the theme's colors: code
/// lines, a chat exchange, a canvas with shapes. Mirrors Tauri `WelcomeSpaceArt`.
struct WelcomeSpaceArt: View {
    let surface: ClientSurface
    let isLifted: Bool

    var body: some View {
        Group {
            switch surface {
            case .code: code
            case .chat: chat
            case .design: design
            }
        }
        .scaleEffect(isLifted ? 1.04 : 1)
        .offset(y: isLifted ? -2 : 0)
        .accessibilityHidden(true)
    }

    private func bar(_ width: CGFloat, _ color: Color) -> some View {
        Capsule().fill(color).frame(width: width, height: 6)
    }

    private var code: some View {
        let line = MokunTheme.ink.opacity(MokunOpacity.tint)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) { bar(28, MokunTheme.accentFill); bar(56, line) }
            HStack(spacing: 6) { bar(40, line); bar(32, MokunTheme.accentFill) }.padding(.leading, 16)
            HStack(spacing: 6) { bar(64, line) }.padding(.leading, 16)
            HStack(spacing: 6) { bar(20, MokunTheme.accentFill); bar(44, line) }
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.raised)
        )
    }

    private func bubble(_ width: CGFloat, mine: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        return Group {
            if mine {
                MokunAccentFill(shape: shape)
            } else {
                shape.fill(MokunTheme.panelBackground)
                    .overlay(shape.strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
            }
        }
        .frame(width: width, height: 24)
    }

    private var chat: some View {
        VStack(spacing: 6) {
            HStack { bubble(96, mine: false); Spacer(minLength: 0) }
            HStack { Spacer(minLength: 0); bubble(72, mine: true) }
            HStack { bubble(56, mine: false); Spacer(minLength: 0) }
        }
        .frame(width: 140)
    }

    private var design: some View {
        ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.raised)
                .frame(width: 136, height: 80)
            Circle()
                .fill(MokunTheme.accentFill)
                .frame(width: 32, height: 32)
                .offset(x: 16, y: 14)
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(MokunTheme.accentFill.opacity(MokunOpacity.dimmed))
                .frame(width: 44, height: 28)
                .rotationEffect(.degrees(isLifted ? -8 : 0))
                .offset(x: 60, y: 34)
            Capsule()
                .fill(MokunTheme.ink.opacity(MokunOpacity.tint))
                .frame(width: 40, height: 6)
                .offset(x: 16, y: 58)
            MokunSymbolImage(name: MokunSymbol.edit, pointSize: MokunIconSize.toolbar, weight: .semibold, opticalScale: 1.1)
                .foregroundStyle(MokunTheme.ink)
                .offset(x: isLifted ? 103.5 : 99.5, y: isLifted ? 48.5 : 52.5)
        }
        .frame(width: 136, height: 80, alignment: .topLeading)
    }
}

// MARK: - Recent row

struct WelcomeRecentRow: View {
    let entry: WelcomeRecentEntry
    let onOpen: () -> Void
    let onRemove: (() -> Void)?

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        Button(action: onOpen) {
            HStack(spacing: 12) {
                MokunIconTile(systemImage: entry.surface.systemImage, size: MokunControlSize.regularIcon)
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.name)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Text(entry.detail)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                Spacer(minLength: 8)
                Text(entry.date, format: .relative(presentation: .named, unitsStyle: .abbreviated))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(shape.fill(isHovered ? MokunTheme.panelBackground : Color.clear))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
        .accessibilityLabel("Open \(entry.name), \(entry.detail)")
        .modifier(RecentRemoveMenu(onRemove: onRemove))
    }
}

private struct RecentRemoveMenu: ViewModifier {
    let onRemove: (() -> Void)?
    func body(content: Content) -> some View {
        if let onRemove {
            content.mokunContextMenu {
                Button(role: .destructive, action: onRemove) {
                    Label("Remove from recents", systemImage: "trash")
                }
            }
        } else {
            content
        }
    }
}

// MARK: - Welcome Greetings

struct WelcomeGreetings {
    private init() {}

    /// The line above a start page's prompt: with a preferred name a plain time-of-day greeting that uses
    /// it, without one `playful` (a `pick()` the page keeps for the visit).
    static func greeting(preferredName: String?, playful: String, now: Date = Date()) -> String {
        let name = preferredName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !name.isEmpty else { return playful }
        let hour = Calendar.current.component(.hour, from: now)
        switch hour {
        case 5..<12: return String(localized: "Good morning, \(name).", comment: "Start page greeting with the user's name")
        case 12..<18: return String(localized: "Good afternoon, \(name).", comment: "Start page greeting with the user's name")
        default: return String(localized: "Good evening, \(name).", comment: "Start page greeting with the user's name")
        }
    }

    /// Whether the person has opened a Code folder before: the last Code workspace or any folder on the recent list.
    /// Until then the coder's lines read as jargon.
    static func usesCode(defaults: UserDefaults = .standard) -> Bool {
        if defaults.string(forKey: MokunDefaultsKey.lastCodeWorkspacePath) != nil { return true }
        guard let data = defaults.data(forKey: MokunDefaultsKey.recentProjects),
              let folders = try? JSONDecoder().decode([RecentProjectsStore.RecentProject].self, from: data) else { return false }
        return !folders.isEmpty
    }

    /// The greeting an empty chat or start page draws; the pools and their selection rules live in `MokunGUIKit`.
    static func pick(surface: MokunSurfaceMode? = nil, usesCode: Bool = WelcomeGreetings.usesCode(), now: Date = Date()) -> String {
        MokunGUIKit.WelcomeGreetings.pick(surface: surface.map(Self.kitSurface), usesCode: usesCode, now: now)
    }

    private static func kitSurface(_ mode: MokunSurfaceMode) -> MokunGUIKit.WelcomeGreetings.Surface {
        mode == .code ? .code : .chat
    }
}

import AppKit
import SwiftUI

/// Tree rows on the comfortable scale (G9+): 32 pt rows with 14 pt names, the
/// same rhythm as the menus that open on them — not a dense 22–24 pt IDE tree.
enum ExplorerMetrics {
    static let rowHeight: CGFloat = MokunControlSize.treeRow
    static let indent: CGFloat = 16
    static let chevronWidth: CGFloat = 20
    static let iconWidth: CGFloat = 20
}

/// One tree row: chevron, icon, name tinted by git status, folder roll-up dot,
/// status badge. Selection / active-file / drop-target highlights.
struct ExplorerTreeRowView: View {
    let row: ExplorerRow
    let isSelected: Bool
    let isActiveFile: Bool
    let isDropTarget: Bool
    /// A change that just landed: a brief accent wash.
    var isHighlighted = false
    let fileStatus: ExplorerDecoration?
    let folderStatus: ExplorerDecoration?
    /// Mokun reads or writes this file (or one inside this folder) right now.
    var live: ExplorerLiveMark? = nil
    let onToggle: () -> Void

    @State private var isHovering = false

    var body: some View {
        HStack(spacing: 0) {
            Color.clear.frame(width: CGFloat(row.depth) * ExplorerMetrics.indent)
            Group {
                if row.node.isDirectory {
                    Button(action: onToggle) {
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                            .rotationEffect(.degrees(row.isExpanded ? 90 : 0))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .frame(width: ExplorerMetrics.chevronWidth, height: ExplorerMetrics.rowHeight)
                            .contentShape(Rectangle())
                            .accessibilityHidden(true)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(row.isExpanded ? String(localized: "Collapse") : String(localized: "Expand"))
                } else {
                    Color.clear.frame(width: ExplorerMetrics.chevronWidth)
                }
            }
            ExplorerNodeLabel(
                name: row.node.name,
                isDirectory: row.node.isDirectory,
                isExpanded: row.isExpanded,
                fileStatus: fileStatus,
                folderStatus: folderStatus,
                live: live
            )
        }
        .padding(.trailing, 8)
        .frame(height: ExplorerMetrics.rowHeight)
        .background(background)
        .overlay(alignment: .leading) {
            if isActiveFile {
                Rectangle().fill(MokunTheme.accent).frame(width: 2)
            }
        }
        .contentShape(Rectangle())
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: row.isExpanded)
        .animation(MokunMotion.standard, value: isHighlighted)
    }

    @ViewBuilder
    private var background: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
        if isDropTarget {
            shape.fill(MokunTheme.accent.opacity(MokunOpacity.tintStrong))
                .overlay(shape.stroke(MokunTheme.accentFill.opacity(MokunOpacity.dimmed), lineWidth: 1))
        } else if isSelected {
            shape.fill(MokunTheme.accent.opacity(MokunOpacity.tint))
        } else if isHighlighted {
            shape.fill(MokunTheme.accent.opacity(MokunOpacity.tint))
        } else if isHovering {
            shape.fill(MokunTheme.panelMuted.opacity(MokunOpacity.strong))
        } else {
            Color.clear
        }
    }
}

/// Icon + name + git decoration, shared by tree rows and search results.
struct ExplorerNodeLabel: View {
    let name: String
    let isDirectory: Bool
    var isExpanded = false
    let fileStatus: ExplorerDecoration?
    var folderStatus: ExplorerDecoration? = nil
    var live: ExplorerLiveMark? = nil
    var nameText: Text? = nil

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: iconName)
                .font(MokunType.glyph(MokunIconSize.control, weight: .medium))
                .foregroundStyle(iconColor)
                .frame(width: ExplorerMetrics.iconWidth)
                .accessibilityHidden(true)
            (nameText ?? Text(name))
                .font(MokunType.chrome(MokunType.body, weight: isDirectory ? .semibold : .medium))
                .foregroundStyle(nameColor)
                .lineLimit(1)
                .truncationMode(.middle)
            Spacer(minLength: 4)
            if let live { ExplorerLiveDot(mark: live) }
            if let fileStatus, !isDirectory, fileStatus.marksRow {
                Text(fileStatus.badge)
                    .font(fileStatus.badgeFont)
                    .foregroundStyle(fileStatus.tint)
                    .frame(minWidth: 12)
                    .help(fileStatus.fileHelp ?? "")
            } else if let folderStatus, isDirectory {
                MokunStatusDot(kind: .warning, tint: folderStatus.tint.opacity(MokunOpacity.nearSolid), label: folderStatus.folderHelp)
                    .padding(.trailing, 4)
                    .help(folderStatus.folderHelp)
            }
        }
    }

    private var iconName: String {
        if isDirectory { return isExpanded ? "folder.fill" : "folder" }
        return WorkspaceFileTreeBuilder.fileIcon(for: name)
    }

    private var iconColor: Color {
        if isDirectory { return MokunTheme.accent.opacity(MokunOpacity.strong) }
        return fileStatus?.gitStatus == .ignored ? MokunTheme.inkMuted.opacity(MokunOpacity.dimmed) : MokunTheme.inkSecondary
    }

    private var nameColor: Color {
        if let status = isDirectory ? nil : fileStatus?.gitStatus {
            switch status {
            case .ignored: return MokunTheme.inkMuted.opacity(MokunOpacity.dimmed)
            case .deleted, .conflict: return MokunTheme.danger.opacity(MokunOpacity.nearSolid)
            case .unknown: break
            default: return status.color
            }
        }
        if isDirectory, folderStatus?.gitStatus == .conflict { return MokunTheme.danger.opacity(MokunOpacity.nearSolid) }
        return isDirectory ? MokunTheme.ink : MokunTheme.inkSecondary
    }
}

/// Inline name field for New File / New Folder / Rename.
struct ExplorerInlineEditRow: View {
    let depth: Int
    let isFolder: Bool
    let initialName: String
    let error: String?
    let validate: (String) -> String?
    let onCommit: (String) -> Void
    let onCancel: () -> Void

    @State private var name: String
    @State private var selection: TextSelection?
    @FocusState private var focused: Bool
    @State private var liveProblem: String?
    /// Set once Enter / Esc / blur resolved the edit, so losing focus as the
    /// row disappears cannot commit a second time.
    @State private var finished = false

    init(
        depth: Int,
        isFolder: Bool,
        initialName: String,
        error: String?,
        validate: @escaping (String) -> String?,
        onCommit: @escaping (String) -> Void,
        onCancel: @escaping () -> Void
    ) {
        self.depth = depth
        self.isFolder = isFolder
        self.initialName = initialName
        self.error = error
        self.validate = validate
        self.onCommit = onCommit
        self.onCancel = onCancel
        _name = State(initialValue: initialName)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Color.clear.frame(width: CGFloat(depth) * ExplorerMetrics.indent + ExplorerMetrics.chevronWidth)
                Image(systemName: isFolder ? "folder" : WorkspaceFileTreeBuilder.fileIcon(for: name))
                    .font(MokunType.glyph(MokunIconSize.control, weight: .medium))
                    .foregroundStyle(isFolder ? MokunTheme.accent.opacity(MokunOpacity.strong) : MokunTheme.inkSecondary)
                    .frame(width: 15)
                    .accessibilityHidden(true)
                TextField(isFolder ? String(localized: "Folder name") : String(localized: "File name"), text: $name, selection: $selection)
                    .textFieldStyle(.plain)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .focused($focused)
                    .onSubmit {
                        finished = true
                        onCommit(name)
                    }
                    .onExitCommand {
                        finished = true
                        onCancel()
                    }
                    .padding(.horizontal, 6)
                    .frame(height: 24)
                    .background(
                        MokunTheme.panelBackground,
                        in: RoundedRectangle(cornerRadius: MokunRadius.segment - 2, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.segment - 2, style: .continuous)
                            .stroke(problem == nil ? MokunTheme.accentFill.opacity(MokunOpacity.strong) : MokunTheme.danger, lineWidth: 1)
                    )
            }
            if let problem {
                Text(problem)
                    .font(MokunType.chrome(MokunType.sectionLabel, weight: .medium))
                    .foregroundStyle(MokunTheme.danger)
                    .padding(.leading, CGFloat(depth) * ExplorerMetrics.indent + ExplorerMetrics.chevronWidth + 21)
            }
        }
        .padding(.trailing, 8)
        .padding(.vertical, 2)
        .onAppear {
            focused = true
            let range = ExplorerTreeModel.renameSelection(for: initialName)
            if range.length > 0, let swiftRange = Range(range, in: initialName) {
                selection = TextSelection(range: swiftRange)
            }
        }
        .onChange(of: name) { _, value in
            finished = false
            liveProblem = value.isEmpty ? nil : validate(value)
        }
        .onChange(of: focused) { _, isFocused in
            // Clicking away commits a valid name (Finder / VS Code behaviour),
            // and abandons an empty one.
            guard !isFocused, !finished else { return }
            finished = true
            if name.trimmingCharacters(in: .whitespaces).isEmpty { onCancel() } else { onCommit(name) }
        }
    }

    private var problem: String? { error ?? liveProblem }
}

/// Quick-filter hit: name with the matched characters emphasized, folder dimmed.
struct ExplorerSearchResultRow: View {
    let hit: WorkspaceFileSearchHit
    let isSelected: Bool
    let fileStatus: ExplorerDecoration?

    var body: some View {
        HStack(spacing: 0) {
            ExplorerNodeLabel(
                name: hit.name,
                isDirectory: false,
                fileStatus: fileStatus,
                nameText: Text(QuickOpenHighlight.attributed(hit.name, positions: hit.positions, offset: hit.path.utf16.count - hit.name.utf16.count))
            )
            if !hit.directory.isEmpty {
                Text(hit.directory)
                    .font(MokunType.chrome(MokunType.sectionLabel, weight: .regular))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.head)
                    .layoutPriority(-1)
            }
        }
        .padding(.horizontal, 8)
        .frame(height: ExplorerMetrics.rowHeight)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                .fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.tint) : .clear)
        )
        .contentShape(Rectangle())
    }
}

/// Bold + accent for matched characters of `text`; `positions` index the full
/// path, so `offset` shifts them onto this substring.
enum QuickOpenHighlight {
    static func attributed(_ text: String, positions: [Int], offset: Int) -> AttributedString {
        var result = AttributedString(text)
        let local = Set(positions.map { $0 - offset }.filter { $0 >= 0 })
        guard !local.isEmpty else { return result }
        var utf16Offset = 0
        var index = result.startIndex
        for character in text {
            let next = result.index(afterCharacter: index)
            if local.contains(utf16Offset) {
                result[index..<next].foregroundColor = MokunTheme.accent
                result[index..<next].inlinePresentationIntent = .stronglyEmphasized
            }
            utf16Offset += character.utf16.count
            index = next
        }
        return result
    }
}

/// "Deleted foo.ts — Undo" notice after an explorer operation.
struct ExplorerUndoNotice: View {
    let undo: ExplorerUndo
    let onUndo: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        MokunNoticeCard(
            tone: .info,
            systemImage: "arrow.uturn.backward.circle",
            content: {
                MokunNoticeText(undo.summary)
                    .lineLimit(1)
                    .truncationMode(.middle)
            },
            trailing: {
                Button("Undo", action: onUndo)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                ExplorerDismissButton(help: String(localized: "Dismiss"), action: onDismiss)
            }
        )
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .task(id: undo.id) {
            try? await Task.sleep(for: .seconds(10))
            if !Task.isCancelled { onDismiss() }
        }
    }
}

/// Small borderless `×` for the explorer's undo and error strips.
struct ExplorerDismissButton: View {
    let help: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: "xmark", pointSize: MokunIconSize.chevron, weight: .bold)
        }
        .buttonStyle(MokunIconButtonStyle(size: 20, cornerRadius: MokunRadius.segment))
        .help(help)
        .accessibilityLabel(help)
    }
}

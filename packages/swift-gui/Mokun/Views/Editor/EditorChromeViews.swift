import AppKit
import SwiftUI

// Tab strip, breadcrumb, banners and status bar around the workspace editor.
// Layout only — every action is a closure into `WorkspaceEditorPanel`.

struct EditorTabActions {
    var select: (WorkspaceEditorTab) -> Void
    var pin: (WorkspaceEditorTab) -> Void
    var close: (WorkspaceEditorTab) -> Void
    var closeOthers: (WorkspaceEditorTab) -> Void
    var closeToTheRight: (WorkspaceEditorTab) -> Void
    var closeSaved: () -> Void
    var closeAll: () -> Void
    var revealInExplorer: (WorkspaceEditorTab) -> Void
}

struct EditorTabBar: View {
    let tabs: [WorkspaceEditorTab]
    let activeTabId: String?
    let actions: EditorTabActions

    var body: some View {
        ScrollViewReader { proxy in
            MokunHorizontalStrip {
                HStack(spacing: 2) {
                    ForEach(tabs) { tab in
                        EditorTabPill(tab: tab, isActive: tab.id == activeTabId, actions: actions)
                            .id(tab.id)
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
            }
            .onChange(of: activeTabId) { _, id in
                guard let id else { return }
                withAnimation(MokunMotion.quick) { proxy.scrollTo(id) }
            }
        }
    }
}

private struct EditorTabPill: View {
    let tab: WorkspaceEditorTab
    let isActive: Bool
    let actions: EditorTabActions

    @State private var isHovering = false

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: WorkspaceFileTreeBuilder.fileIcon(for: tab.fileName))
                .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                .foregroundStyle(isActive ? MokunTheme.ink : MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Text(tab.fileName)
                .font(MokunType.chrome(MokunType.label, weight: isActive ? .semibold : .medium))
                .italic(!tab.isPinned)
                .strikethrough(tab.diskState == .deletedOnDisk, color: MokunTheme.danger)
                .lineLimit(1)
                .foregroundStyle(isActive ? MokunTheme.ink : MokunTheme.inkSecondary)
            closeGlyph
        }
        .padding(.leading, 10)
        .padding(.trailing, 6)
        .frame(height: 32)
        // The paper card is already panel-colored: the active tab is raised
        // on the muted fill with a soft stroke (inspector tab-cluster look).
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(isActive ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : (isHovering ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : .clear))
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .stroke(isActive ? MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid) : .clear, lineWidth: 1)
        )
        .contentShape(Rectangle())
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: isHovering)
        .onTapGesture(count: 2) { actions.pin(tab) }
        .mokunTapAction { actions.select(tab) }
        .accessibilityAddTraits(isActive ? .isSelected : [])
        .help(tab.isPinned
            ? tab.relativePath
            : String(localized: "\(tab.relativePath) — preview (double-click to keep open)"))
        .mokunContextMenu {
            Button("Close") { actions.close(tab) }
            Button("Close others") { actions.closeOthers(tab) }
            Button("Close to the right") { actions.closeToTheRight(tab) }
            Button("Close saved") { actions.closeSaved() }
            Button("Close all") { actions.closeAll() }
            Divider()
            if !tab.isPinned {
                Button("Keep open") { actions.pin(tab) }
            }
            Button("Copy path") { copy(tab.absolutePath ?? tab.relativePath) }
            Button("Copy relative path") { copy(tab.relativePath) }
            Button("Show in the file list") { actions.revealInExplorer(tab) }
            Button("Reveal in Finder") {
                guard let path = tab.absolutePath else { return }
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(tab.isDirty ? String(localized: "\(tab.fileName), unsaved") : tab.fileName)
        .accessibilityAddTraits(isActive ? .isSelected : [])
        .accessibilityAction(named: Text("Close")) { actions.close(tab) }
        .accessibilityAction(named: Text("Keep open")) { if !tab.isPinned { actions.pin(tab) } }
    }

    /// Dirty dot that turns into a close button on hover — the familiar editor idiom.
    private var closeGlyph: some View {
        Button { actions.close(tab) } label: {
            ZStack {
                if tab.isDirty && !isHovering {
                    Circle().fill(MokunTheme.accent).frame(width: 7, height: 7)
                } else {
                    Image(systemName: "xmark")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .opacity(isHovering || isActive ? 1 : 0)
                        .accessibilityHidden(true)
                }
            }
            .frame(width: 16, height: 16)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help("Close")
        .accessibilityLabel("Close")
    }

    private func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }
}

/// `src › agent › file.ts` — each folder segment reveals itself in the explorer.
struct EditorBreadcrumb: View {
    let relativePath: String
    let onRevealFolder: (String) -> Void

    var body: some View {
        let segments = relativePath.split(separator: "/").map(String.init)
        MokunHorizontalStrip {
            HStack(spacing: 4) {
                ForEach(Array(segments.enumerated()), id: \.offset) { index, segment in
                    let isLast = index == segments.count - 1
                    if index > 0 {
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .accessibilityHidden(true)
                    }
                    if isLast {
                        Text(segment)
                            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                    } else {
                        Button(segment) {
                            onRevealFolder(segments.prefix(index + 1).joined(separator: "/"))
                        }
                        .buttonStyle(.plain)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
            }
            .lineLimit(1)
        }
    }
}

/// Changed / deleted on disk while the buffer is dirty.
struct EditorDiskNotice: View {
    let tab: WorkspaceEditorTab
    let onReload: () -> Void
    let onKeepMine: () -> Void

    var body: some View {
        MokunNoticeCard(
            tone: .warning,
            systemImage: tab.diskState == .deletedOnDisk ? "trash" : "arrow.triangle.2.circlepath",
            content: {
                MokunNoticeText(message).lineLimit(2)
            },
            trailing: {
                if tab.diskState == .changedOnDisk {
                    Button(MokunAction.pageReload.label, action: onReload)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                }
                Button(tab.diskState == .deletedOnDisk ? String(localized: "Keep buffer") : String(localized: "Keep mine"), action: onKeepMine)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
        )
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
    }

    private var message: String {
        switch tab.diskState {
        case .deletedOnDisk:
            return String(localized: "\(tab.fileName) was deleted or moved on disk. Saving recreates it.")
        case .changedOnDisk:
            return String(localized: "\(tab.fileName) changed on disk while you were editing — most likely by the agent.")
        case .inSync:
            return ""
        }
    }
}

private struct GoToLineField: View {
    let lineCount: Int
    /// Nil for something that is no number.
    let onSubmit: (Int?) -> Void
    @State private var text = ""

    var body: some View {
        HStack(spacing: 8) {
            Text("Go to line")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
            TextField("Line", text: $text)
                .mokunTextFieldChrome(height: 28)
                .frame(width: 90)
                .onSubmit { onSubmit(Int(text.trimmingCharacters(in: .whitespaces))) }
            Text("of \(lineCount)")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .padding(12)
    }
}

/// `Ln 12, Col 4 · Spaces: 2 · LF · UTF-8 · TypeScript`
struct EditorStatusBar: View {
    let tab: WorkspaceEditorTab
    @Binding var wrapLines: Bool
    @Binding var goToLinePresented: Bool
    let onGoToLine: (Int) -> Void

    var body: some View {
        HStack(spacing: 14) {
            if tab.kind == .text {
                let position = EditorTextCommands.position(in: tab.content, at: tab.selection.location)
                Button { goToLinePresented = true } label: {
                    Text(tab.selection.length > 0
                        ? String(localized: "Ln \(String(position.line)), Col \(String(position.column)) (\(tab.selection.length) selected)")
                        : String(localized: "Ln \(String(position.line)), Col \(String(position.column))"))
                }
                .buttonStyle(.plain)
                .help("Go to line… (⌃G)")
                .popover(isPresented: $goToLinePresented, arrowEdge: .top) {
                    GoToLineField(lineCount: EditorTextCommands.lineCount(of: tab.content)) { line in
                        if let line { onGoToLine(line) }
                        goToLinePresented = false
                    }
                }
                Text(tab.indentation.label)
                Text(tab.lineEnding.rawValue)
                Text("UTF-8")
            } else if let size = tab.fileSize {
                Text(ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file))
            }
            Spacer(minLength: 8)
            if tab.kind == .text {
                Button {
                    wrapLines.toggle()
                } label: {
                    MokunSymbolImage(
                        name: wrapLines ? "text.justify.left" : "arrow.left.and.right",
                        pointSize: MokunIconSize.tiny,
                        weight: .semibold
                    )
                }
                .buttonStyle(MokunIconButtonStyle(size: 20, cornerRadius: MokunRadius.segment, isActive: wrapLines))
                .help(wrapLines ? String(localized: "Disable word wrap") : String(localized: "Enable word wrap"))
                .accessibilityLabel(wrapLines ? String(localized: "Disable word wrap") : String(localized: "Enable word wrap"))
            }
            Text(languageLabel)
        }
        .font(MokunType.chrome(MokunType.badge, weight: .medium))
        .foregroundStyle(MokunTheme.inkMuted)
        .padding(.horizontal, 12)
        .frame(height: 28)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.faint))
    }

    private var languageLabel: String {
        switch tab.kind {
        case .image: return String(localized: "Image")
        case .document: return (tab.relativePath as NSString).pathExtension.uppercased()
        case .binary: return String(localized: "Binary")
        case .tooLarge: return String(localized: "Large file")
        case .text:
            let normalized = SyntaxHighlighter.normalize(tab.language)
            switch normalized {
            case "plaintext": return String(localized: "Plain text")
            case "typescript": return "TypeScript"
            case "javascript": return "JavaScript"
            case "csharp": return "C#"
            case "cpp": return "C++"
            case "json", "yaml", "toml", "html", "css", "scss", "sql", "xml", "php":
                return normalized.uppercased()
            default: return normalized.prefix(1).uppercased() + normalized.dropFirst()
            }
        }
    }
}

import SwiftUI

/// What the Folder panel's search field looks through.
enum ExplorerSearchScope: Hashable {
    case names, contents
}

struct ExplorerSearchScopePicker: View {
    @Binding var scope: ExplorerSearchScope

    var body: some View {
        MokunSegmentedControl(
            segments: [
                .init(value: ExplorerSearchScope.names, title: "File names", help: "File names"),
                .init(value: ExplorerSearchScope.contents, title: "File contents", help: "File contents")
            ],
            selection: scope,
            scale: .inline,
            fillsWidth: true,
            accessibilityLabel: "Search in",
            onSelect: { scope = $0 }
        )
        .padding(.horizontal, 12)
        .padding(.bottom, 10)
    }
}

/// Lines that hold the searched text, grouped by file; a click opens the editor at the line.
struct ExplorerTextResults: View {
    let search: WorkspaceTextSearchModel
    let onOpen: (_ path: String, _ line: Int) -> Void

    var body: some View {
        let matches = search.matches
        if matches.files.isEmpty {
            Group {
                if search.isSearching {
                    InspectorLoadingState(text: String(localized: "Searching"))
                } else if let error = matches.error {
                    MokunEmptyState(
                        systemImage: "exclamationmark.triangle", title: "Could not search the files", text: "\(error)")
                } else {
                    MokunEmptyState(systemImage: "magnifyingglass", title: "No matches", text: "Try fewer or different characters.")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    Text(summary(matches))
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                    ForEach(matches.files) { file in
                        header(file)
                        ForEach(file.matches) { match in
                            ExplorerTextResultRow(match: match) { onOpen(file.path, match.line) }
                                .accessibilityLabel(rowLabel(file, match))
                        }
                    }
                }
                .padding(6)
            }
        }
    }

    private func summary(_ matches: WorkspaceTextMatches) -> String {
        let files = String(localized: "\(matches.files.count) files")
        return matches.truncated
            ? String(localized: "The first \(matches.matchCount) matches, in \(files)")
            : String(localized: "\(matches.matchCount) matches in \(files)")
    }

    private func rowLabel(_ file: WorkspaceTextMatches.File, _ match: WorkspaceTextMatches.Line) -> String {
        String(localized: "\((file.path as NSString).lastPathComponent), line \(match.line): \(match.shown.text)")
    }

    private func header(_ file: WorkspaceTextMatches.File) -> some View {
        let folder = (file.path as NSString).deletingLastPathComponent
        return HStack(spacing: 6) {
            ExplorerNodeLabel(name: (file.path as NSString).lastPathComponent, isDirectory: false, fileStatus: nil)
                .layoutPriority(1)
            Text(folder)
                .font(MokunType.chrome(MokunType.sectionLabel, weight: .regular))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.head)
            Spacer(minLength: 0)
            Text(verbatim: "\(file.matches.count)")
                .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .padding(.horizontal, 8)
        .frame(height: ExplorerMetrics.rowHeight)
        .help(file.path)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

private struct ExplorerTextResultRow: View {
    let match: WorkspaceTextMatches.Line
    let onOpen: () -> Void
    @State private var isHovered = false

    var body: some View {
        let shown = match.shown
        Button(action: onOpen) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(verbatim: "\(match.line)")
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(minWidth: 28, alignment: .trailing)
                Text(QuickOpenHighlight.attributed(shown.text, positions: shown.positions, offset: 0))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 0)
            }
            .font(MokunType.mono(MokunType.monoCaption))
            .padding(.horizontal, 8)
            .frame(height: ExplorerMetrics.rowHeight)
            .background(SidebarRowBackground(
                cornerRadius: MokunRadius.segment, isSelected: false,
                hoverFill: isHovered ? MokunTheme.ink.opacity(MokunOpacity.hoverFill) : .clear
            ))
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
        .onHover { isHovered = $0 }
        .help(shown.text)
    }
}

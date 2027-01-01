import MokunGUIKit
import SwiftUI

/// A file of the commit card: whether it goes in, and opened its places with a tick each.
struct GitCommitFileRow: View {
    static let height: CGFloat = 26
    private static let arrowSize: CGFloat = 20

    let file: GitCommitFile
    let model: GitCommitModel
    /// Another file of the list can be opened, so this one keeps the room for the arrow.
    let isIndented: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                if file.divisible == true { arrow } else if isIndented { Color.clear.frame(width: Self.arrowSize, height: 1) }
                tick
                Spacer(minLength: 8)
                if let kind {
                    Text(kind)
                        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                if let bytes = file.bytes {
                    Text(verbatim: ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file))
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                DiffStatBadges(
                    additions: file.insertions, deletions: file.deletions,
                    font: MokunType.mono(MokunType.monoCaption, weight: .medium)
                )
            }
            .frame(height: Self.height)
            .help(file.path)
            if isOpen { GitCommitFileHunks(path: file.path, model: model).padding(.bottom, 8) }
        }
    }

    private var isOpen: Bool { model.opened.contains(file.path) }
    private var name: String { (file.path as NSString).lastPathComponent }

    private var arrow: some View {
        Button { Task { await model.toggleOpened(file.path) } } label: {
            MokunSymbolImage(name: isOpen ? "chevron.down" : "chevron.right", pointSize: MokunIconSize.chevron, weight: .semibold)
        }
        .buttonStyle(MokunIconButtonStyle(size: Self.arrowSize, cornerRadius: MokunRadius.segment))
        .accessibilityLabel(isOpen ? String(localized: "Hide the places that changed in \(name)") : String(localized: "Show the places that changed in \(name)"))
    }

    /// Two bindings so the box can stand for a part: any of the file, and all of it.
    private var tick: some View {
        let extent = model.selection.extent(of: file.path)
        let set = { (included: Bool) in model.setWhole(file.path, included) }
        let aside = file.otherChanges == true
            ? String(localized: "Also changed outside this chat")
            : (file.path as NSString).deletingLastPathComponent
        return Toggle(
            sources: [Binding(get: { extent != .none }, set: set), Binding(get: { extent == .whole }, set: set)],
            isOn: \.self
        ) {
            HStack(spacing: 6) {
                Text(verbatim: name)
                    .foregroundStyle(extent == .none ? MokunTheme.inkMuted : MokunTheme.ink)
                    .strikethrough(file.change == .deleted)
                    .lineLimit(1)
                    .layoutPriority(1)
                if !aside.isEmpty {
                    Text(verbatim: aside)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.head)
                }
            }
            .font(MokunType.chrome(MokunType.caption))
        }
        .toggleStyle(.mokunCheckbox)
    }

    private var kind: String? {
        switch file.change {
        case .added: String(localized: "New")
        case .deleted: String(localized: "Deleted")
        case .modified: nil
        }
    }
}

private struct GitCommitFileHunks: View {
    let path: String
    let model: GitCommitModel

    var body: some View {
        if let hunks = model.hunks[path] {
            if let preview = ToolDiffPreviewData.parse(toolName: path, text: "", structuredDiff: hunks.map(\.text).joined(separator: "\n")) {
                ToolDiffPreview(preview: preview, showsChromeHeader: false, showsLayoutToggle: false)
                    .environment(\.diffHunkChoice, choice(among: hunks, in: preview))
            } else {
                Text("This file can only go in whole.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        } else {
            MokunSpinner(size: .mini)
        }
    }

    private func choice(among hunks: [GitCommitHunk], in preview: ToolDiffPreviewData) -> DiffHunkChoice {
        let shown = Dictionary(zip(preview.hunks.map(\.id), hunks)) { first, _ in first }
        return DiffHunkChoice(
            isChosen: { hunk in shown[hunk.id].map { model.selection.holds($0.id, of: path) } ?? false },
            note: { hunk in shown[hunk.id]?.otherChanges == true ? String(localized: "Also changed outside this chat") : nil },
            toggle: { hunk in if let chosen = shown[hunk.id] { model.toggleHunk(chosen.id, of: path) } }
        )
    }
}

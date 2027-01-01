import SwiftUI

/// The commit before it happens, over the git strip: its message, written by Mokun and open to change,
/// and the files that go in.
struct GitCommitCard: View {
    @Bindable var model: GitCommitModel
    let branch: String?
    let onClose: () -> Void
    /// The commit is made; its first line says which.
    let onCommitted: (_ subject: String) -> Void

    /// Files the card shows before its list scrolls.
    private static let listHeight: CGFloat = 6.5 * GitCommitFileRow.height

    var body: some View {
        let card = RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
        VStack(alignment: .leading, spacing: 12) {
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
                .accessibilityAddTraits(.isHeader)
            content
        }
        .padding(14)
        .background(card.fill(MokunTheme.panelBackground))
        .overlay(card.stroke(MokunTheme.border, lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
        .onExitCommand(perform: onClose)
    }

    private var title: String {
        branch.map { String(localized: "Commit to \($0)") } ?? String(localized: "Commit")
    }

    @ViewBuilder
    private var content: some View {
        if let files = model.files {
            if files.isEmpty {
                notice(model.notice ?? String(localized: "There is nothing to commit."))
                HStack {
                    Spacer(minLength: 0)
                    Button("Close", action: onClose).buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            } else {
                messageField
                VStack(alignment: .leading, spacing: 0) {
                    if files.count > 1 {
                        allFilesRow(leftOut: files.count - model.chosen.count)
                    }
                    fileList(files)
                }
                if let text = model.notice { notice(text) }
                actions
            }
        } else {
            HStack(spacing: 8) {
                MokunSpinner()
                notice(String(localized: "Reading the changes…"))
            }
        }
    }

    /// Counts the files left out: the list scrolls, and they stand at its end.
    private func allFilesRow(leftOut: Int) -> some View {
        HStack(spacing: 8) {
            Toggle(isOn: $model.includesAll) {
                Text("All files").font(MokunType.chrome(MokunType.caption, weight: .semibold))
            }
            .toggleStyle(.mokunCheckbox)
            Spacer(minLength: 0)
            if leftOut > 0 {
                Text("\(leftOut) not included").font(MokunType.chrome(MokunType.caption))
            }
        }
        .foregroundStyle(MokunTheme.inkMuted)
        .frame(height: GitCommitFileRow.height)
    }

    private var messageField: some View {
        let box = RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        return VStack(alignment: .leading, spacing: 6) {
            Text(model.isDrafted ? String(localized: "Message, written by Mokun") : String(localized: "Message"))
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
            HStack(alignment: .top, spacing: 8) {
                TextField(
                    model.isWriting ? String(localized: "Mokun is writing the message…") : String(localized: "What this commit changes"),
                    text: $model.message, axis: .vertical
                )
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                // A fixed height: the files below stay where they are while the message arrives.
                .lineLimit(4, reservesSpace: true)
                .accessibilityLabel("Commit message")
                if model.isWriting { MokunSpinner(size: .mini) }
            }
            .padding(10)
            .background(box.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
            .overlay(box.stroke(MokunTheme.borderSoft, lineWidth: 1))
        }
    }

    private func fileList(_ files: [GitCommitFile]) -> some View {
        ClampedHeightLayout(maxHeight: Self.listHeight) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(files) { file in
                        GitCommitFileRow(file: file, isIncluded: inclusion(of: file.path))
                    }
                }
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    private func inclusion(of path: String) -> Binding<Bool> {
        Binding(
            get: { model.selected.contains(path) },
            set: { included in
                if included { model.selected.insert(path) } else { model.selected.remove(path) }
            }
        )
    }

    /// Beside an open page the chat is too narrow for one row: the card must not widen it.
    private var actions: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                writeAgainButton
                Spacer(minLength: 8)
                closingButtons
            }
            VStack(alignment: .trailing, spacing: 8) {
                closingButtons
                writeAgainButton
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
    }

    private var writeAgainButton: some View {
        Button("Write it again") { model.start { await $0.write() } }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .disabled(model.isWriting || model.isCommitting || model.chosen.isEmpty)
    }

    private var closingButtons: some View {
        HStack(spacing: 8) {
            Button("Cancel", action: onClose)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                .disabled(model.isCommitting)
            Button("Commit \(model.chosen.count) files") {
                model.start { if await $0.commit() { onCommitted($0.subject) } }
            }
            .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            .disabled(!model.canCommit)
        }
    }

    private func notice(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
    }
}

private struct GitCommitFileRow: View {
    static let height: CGFloat = 26

    let file: GitCommitFile
    @Binding var isIncluded: Bool

    var body: some View {
        let aside = file.otherChanges == true
            ? String(localized: "Also changed outside this chat")
            : (file.path as NSString).deletingLastPathComponent
        HStack(spacing: 8) {
            Toggle(isOn: $isIncluded) {
                HStack(spacing: 6) {
                    Text(verbatim: (file.path as NSString).lastPathComponent)
                        .foregroundStyle(isIncluded ? MokunTheme.ink : MokunTheme.inkMuted)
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
            Spacer(minLength: 8)
            if let kind {
                Text(kind)
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            DiffStatBadges(
                additions: file.insertions, deletions: file.deletions,
                font: MokunType.mono(MokunType.monoCaption, weight: .medium)
            )
        }
        .frame(height: Self.height)
        .help(file.path)
    }

    private var kind: String? {
        switch file.change {
        case .added: String(localized: "New")
        case .deleted: String(localized: "Deleted")
        case .modified: nil
        }
    }
}

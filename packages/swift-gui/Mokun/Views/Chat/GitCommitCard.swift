import SwiftUI

/// The commit before it happens, over the git strip: its message, written by Mokun and open to change,
/// and the files that go in.
struct GitCommitCard: View {
    @Bindable var model: GitCommitModel
    let branch: String?
    let onClose: () -> Void
    /// The commit is made; its first line says which.
    let onCommitted: (_ subject: String) -> Void

    private static let messageLines = 4...12
    /// Files the card shows before its list scrolls.
    private static let listHeight: CGFloat = 6.5 * GitCommitFileRow.height
    /// With a file opened, room for a change and the lines around it.
    private static let openedListHeight: CGFloat = 14.5 * GitCommitFileRow.height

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
            Toggle(
                sources: [Binding(get: { model.includesSome }, set: { model.includesAll = $0 }), $model.includesAll],
                isOn: \.self
            ) {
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
                // Room for a usual message from the start, and more for a longer one: no line of it stays unseen.
                .lineLimit(Self.messageLines)
                .accessibilityLabel("Commit message")
                if model.isWriting { MokunSpinner(size: .mini) }
            }
            .padding(10)
            .background(box.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
            .overlay(box.stroke(MokunTheme.borderSoft, lineWidth: 1))
        }
    }

    private func fileList(_ files: [GitCommitFile]) -> some View {
        ClampedHeightLayout(maxHeight: model.opened.isEmpty ? Self.listHeight : Self.openedListHeight) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(files) { file in
                        GitCommitFileRow(file: file, model: model, isIndented: files.contains { $0.divisible == true })
                    }
                }
            }
            .mokunScrollCue()
        }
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

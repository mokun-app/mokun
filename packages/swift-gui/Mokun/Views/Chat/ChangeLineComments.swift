import AppKit
import MokunGUIKit
import SwiftUI

/// Set around a diff whose lines take comments.
struct ChangeCommenting {
    let store: ChangesReviewStore
    let chat: String?
    let path: String

    func place(_ line: ToolDiffLine) -> ChangeLine { ChangeLine(path: path, line: line) }
}

extension ToolDiffRow {
    /// An unchanged line stands on both sides and is one line: the new file's.
    func commentLine(at line: ToolDiffLine?) -> ToolDiffLine? {
        line?.kind == .context ? after ?? line : line
    }

    var commentLines: [ToolDiffLine] {
        let lines = [commentLine(at: before), after].compactMap { $0 }
        return lines.count == 2 && lines[0] == lines[1] ? [lines[0]] : lines
    }
}

private struct ChangeCommentingKey: EnvironmentKey {
    static let defaultValue: ChangeCommenting? = nil
}

extension EnvironmentValues {
    var changeCommenting: ChangeCommenting? {
        get { self[ChangeCommentingKey.self] }
        set { self[ChangeCommentingKey.self] = newValue }
    }
}

extension View {
    /// Makes a diff line open a comment field under it, where the diff takes comments.
    func changeCommentTarget(_ line: ToolDiffLine?) -> some View {
        modifier(ChangeCommentTarget(line: line))
    }

    /// Text in a diff can be selected, unless a click on it writes a comment.
    func diffTextSelection() -> some View {
        modifier(DiffTextSelection())
    }
}

private struct DiffTextSelection: ViewModifier {
    @Environment(\.changeCommenting) private var commenting

    func body(content: Content) -> some View {
        if commenting == nil {
            content.textSelection(.enabled)
        } else {
            content
        }
    }
}

private struct ChangeCommentTarget: ViewModifier {
    let line: ToolDiffLine?
    @Environment(\.changeCommenting) private var commenting
    @State private var isHovered = false

    func body(content: Content) -> some View {
        if let commenting, let line {
            content
                .overlay {
                    if isHovered { MokunTheme.ink.opacity(MokunOpacity.hoverFill).allowsHitTesting(false) }
                }
                .contentShape(Rectangle())
                .onHover { isHovered = $0 }
                .accessibilityElement(children: .combine)
                .mokunTapAction(takesFocus: false) { comment(on: line, commenting) }
                // The menu's catcher is a view of its own: only the line under the pointer has one.
                .mokunContextMenu(isEnabled: isHovered) {
                    Button("Comment on this line") { comment(on: line, commenting) }
                    Button("Copy line") { copy(line.text) }
                }
                .accessibilityHint("Comment on this line")
        } else {
            content
        }
    }

    private func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    private func comment(on line: ToolDiffLine, _ commenting: ChangeCommenting) {
        // Not animated: the field scrolls itself into view, which takes its full height.
        commenting.store.beginComment(at: commenting.place(line), in: commenting.chat)
    }
}

/// The comments on `lines` and the field of a new one, drawn under their row.
struct ChangeCommentSlot: View {
    let lines: [ToolDiffLine]
    @Environment(\.changeCommenting) private var commenting

    var body: some View {
        if let commenting {
            ForEach(lines.map(commenting.place), id: \.self) { place in
                ForEach(commenting.store.comments(in: commenting.chat).filter { $0.place == place }) { comment in
                    ChangeCommentCard(comment: comment) {
                        withAnimation(MokunMotion.quick) {
                            commenting.store.removeComment(comment.id, in: commenting.chat)
                        }
                    }
                }
                if let draft = commenting.store.draft(at: place, in: commenting.chat) {
                    ChangeCommentField(
                        number: place.line.number,
                        draft: draft,
                        onCancel: { commenting.store.cancelComment(at: place, in: commenting.chat) },
                        onAdd: { commenting.store.addComment(at: place, in: commenting.chat) }
                    )
                }
            }
        }
    }
}

private struct ChangeCommentCard: View {
    let comment: ChangeComment
    let onRemove: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Text(comment.text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: onRemove) {
                Image(systemName: "xmark")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                    .contentShape(Rectangle())
                    .accessibilityHidden(true)
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.badge))
            .help("Remove comment")
            .accessibilityLabel("Remove comment")
        }
        .padding(.leading, 10)
        .padding(.trailing, 6)
        .padding(.vertical, 6)
        .changeCommentBox()
    }
}

private struct ChangeCommentField: View {
    let number: Int
    @Bindable var draft: ChangeCommentDraft
    let onCancel: () -> Void
    let onAdd: () -> Void
    @FocusState private var isFocused: Bool

    private var isEmpty: Bool { draft.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Line \(String(number))")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.accent)
            TextField("What should change here?", text: $draft.text, axis: .vertical)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1...8)
                .focused($isFocused)
                .onSubmit(onAdd)
                .onExitCommand(perform: onCancel)
                .accessibilityLabel("Comment on line \(number)")
            HStack(spacing: 6) {
                Spacer(minLength: 0)
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                Button("Add comment", action: onAdd)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                    .keyboardShortcut(isFocused ? KeyboardShortcut(.return, modifiers: .command) : nil)
                    .disabled(isEmpty)
            }
        }
        .padding(10)
        .changeCommentBox()
        // A comment on the last visible line opens below the edge.
        .background(ScrolledIntoView())
        .mokunFocusOnAppear { isFocused = true }
    }
}

/// Scrolls the views around it until the place it fills shows, and again when it grows.
private struct ScrolledIntoView: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView { Marker() }
    func updateNSView(_ view: NSView, context: Context) {}

    private final class Marker: NSView {
        override func setFrameSize(_ newSize: NSSize) {
            let grew = newSize.height > frame.height
            super.setFrameSize(newSize)
            guard grew else { return }
            Task { @MainActor [weak self] in
                guard let self else { return }
                scrollToVisible(bounds)
            }
        }
    }
}

private extension View {
    func changeCommentBox() -> some View {
        let box = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        return background(box.fill(MokunTheme.panelBackground))
            .overlay(box.stroke(MokunTheme.accentFill.opacity(MokunOpacity.dimmed), lineWidth: 1))
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
    }
}

/// The comments that go out with the next message, as one chip in the composer; a click shows them.
struct ComposerChangeComments: View {
    let comments: [ChangeComment]
    let onShow: () -> Void
    let onRemove: () -> Void
    @State private var isHovered = false

    var body: some View {
        MokunChip(systemImage: "text.bubble", isHovered: isHovered, onRemove: onRemove, removeLabel: "Remove comments") {
            Button(action: onShow) {
                Text(ChangeComment.summary(comments))
                    .lineLimit(1)
                    .foregroundStyle(MokunTheme.ink)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Show the comments")
        }
        .onHover { isHovered = $0 }
        .transition(.scale(scale: 0.85, anchor: .bottomLeading).combined(with: .opacity))
    }
}

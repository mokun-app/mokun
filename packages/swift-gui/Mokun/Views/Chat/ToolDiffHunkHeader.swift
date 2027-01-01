import MokunGUIKit
import SwiftUI

/// Takes one hunk of a diff back. Set around a diff whose hunks can be discarded.
struct DiffHunkDiscard {
    let discard: @MainActor @Sendable (ToolDiffHunk) -> Void
}

/// Whether a hunk goes along, ticked in its header. Set around a diff whose hunks can be chosen.
struct DiffHunkChoice {
    let isChosen: @MainActor (ToolDiffHunk) -> Bool
    /// What is special about it.
    let note: @MainActor (ToolDiffHunk) -> String?
    let toggle: @MainActor (ToolDiffHunk) -> Void
}

extension EnvironmentValues {
    @Entry var diffHunkDiscard: DiffHunkDiscard?
    @Entry var diffHunkChoice: DiffHunkChoice?
}

struct ToolDiffHunkHeader: View {
    let hunk: ToolDiffHunk
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.diffHunkDiscard) private var discard
    @Environment(\.diffHunkChoice) private var choice

    var body: some View {
        HStack(spacing: 8) {
            if let choice {
                Toggle(isOn: Binding(get: { choice.isChosen(hunk) }, set: { _ in choice.toggle(hunk) })) {
                    Text("Include this change").hidden().frame(width: 0, height: 0)
                }
                .toggleStyle(.mokunCheckbox)
            }
            Text(hunk.header)
                .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let note = choice?.note(hunk) {
                Text(note)
                    .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            if let discard {
                Button { discard.discard(hunk) } label: {
                    MokunSymbolImage(name: "arrow.uturn.backward", pointSize: MokunIconSize.inline, weight: .semibold)
                        .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                }
                .buttonStyle(MokunIconButtonStyle(size: 22, cornerRadius: MokunRadius.segment))
                .focusable(false)
                .help("Discard this hunk")
                .accessibilityLabel("Discard this hunk")
            }
        }
        .padding(.horizontal, 8)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
    }
}

/// A hunk that stays behind is paler than the ones that go along.
private struct DiffHunkDimming: ViewModifier {
    let hunk: ToolDiffHunk
    @Environment(\.diffHunkChoice) private var choice

    func body(content: Content) -> some View {
        content.opacity(choice?.isChosen(hunk) == false ? MokunOpacity.dimmed : 1)
    }
}

extension View {
    func dimmedUnlessChosen(_ hunk: ToolDiffHunk) -> some View { modifier(DiffHunkDimming(hunk: hunk)) }
}

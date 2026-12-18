import SwiftUI

/// The file editor in the shell's companion slot: a paper card beside the chat, sized by
/// `MainShellLayout` exactly like the browser (resize handle while split). The inspector stays beside
/// it as the file explorer.
struct EditorCompanionColumn: View {
    let shellLayout: MainShellLayout
    let height: CGFloat
    @Binding var width: Double

    var body: some View {
        let split = shellLayout.companion
        WorkspaceEditorPanel()
            .shellFloatingCard(.paper)
            .padding(.horizontal, ShellCardMetrics.inset)
            .padding(.top, ShellCardMetrics.top)
            .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
            .shellCompanionColumn(
                width: split.companionLayoutWidth,
                height: height,
                isShown: split.showsCompanion,
                handle: split.presentation == .split
                    ? ShellColumnResizeHandle(
                        width: $width,
                        minimum: ShellCompanion.editor.minimumWidth,
                        maximum: shellLayout.companionDragMaximum(for: .editor),
                        standard: ShellCompanion.editor.standardWidth,
                        growth: .leading,
                        accessibilityLabel: String(localized: "Resize editor")
                    ) : nil
            )
    }
}

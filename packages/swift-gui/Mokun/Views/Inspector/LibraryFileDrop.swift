import SwiftUI

/// Files dropped from Finder onto the browser; inert where no project takes them.
struct LibraryFileDrop: ViewModifier {
    let isEnabled: Bool
    @Binding var isTargeted: Bool
    let onDrop: ([URL]) -> Void

    @ViewBuilder
    func body(content: Content) -> some View {
        if isEnabled {
            content.dropDestination(for: URL.self) { urls, _ in
                let files = urls.filter(\.isFileURL)
                guard !files.isEmpty else { return false }
                onDrop(files)
                return true
            } isTargeted: { isTargeted = $0 }
        } else {
            content
        }
    }
}

/// The drop target's mark over the files: they would be copied into the project.
struct LibraryDropHighlight: View {
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
        shape
            .fill(MokunTheme.accentSoft.opacity(MokunOpacity.dimmed))
            .overlay(shape.strokeBorder(MokunTheme.accentFill, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4])))
            .overlay {
                Text("Drop to add to the project")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(MokunTheme.panelBackground))
                    .overlay(Capsule().stroke(MokunTheme.accentFill.opacity(MokunOpacity.dimmed), lineWidth: 1))
            }
            .padding(-6)
            .allowsHitTesting(false)
            .transition(.opacity)
    }
}

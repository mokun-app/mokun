import SwiftUI

/// Canvas header geometry. The controls are the shared chrome in
/// `App/MokunControls.swift`; Tauri mirrors these values in
/// `ChatCanvasPane.tsx` (`CANVAS_CHROME`).
enum ChatCanvasChromeMetrics {
    /// The canvas card starts level with the inspector card, so a header this
    /// tall puts both dividers on one line.
    static let headerHeight: CGFloat = RightInspectorMetrics.cardContentTopInset
        + RightInspectorMetrics.headerHeight
}

/// The read-only source of a Canvas file (a footnote on whiteboard files, whose
/// editor renders the spec).
struct ChatCanvasSourceView: View {
    /// nil while the file is read.
    let text: String?
    let isWhiteboard: Bool

    var body: some View {
        if let text {
            VStack(spacing: 0) {
                if isWhiteboard {
                    Text("Rendered from the whiteboard spec.")
                        .font(MokunType.chrome(MokunType.caption, weight: .regular))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Divider()
                }
                ScrollView([.horizontal, .vertical], showsIndicators: true) {
                    Text(text)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        } else {
            // `ArtifactSourceText.load` always answers (unreadable files say so).
            CanvasLoadingState(text: String(localized: "Loading source"))
        }
    }
}

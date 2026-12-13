import SwiftUI

/// One file drilled into from the Overview: a back bar and the file's detail.
struct OverviewArtifactDetail: View {
    let artifact: InspectorArtifact
    let sessionId: String?
    let isShownInCanvas: Bool
    let keepAction: ArtifactKeepAction?
    var contextAction: ArtifactContextAction? = nil
    let onBack: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Button(action: onBack) {
                    HStack(spacing: 4) {
                        Image(systemName: "chevron.left")
                            .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                            .accessibilityHidden(true)
                        Text("Overview")
                            .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    }
                    .foregroundStyle(MokunTheme.accent)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("Back to the overview")
                Spacer(minLength: 8)
                Text(artifact.displayName)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            .padding(.horizontal, 14)
            .frame(height: 36)
            MokunDivider(strength: .section)
            ArtifactDetail(
                artifact: artifact,
                isShownInCanvas: isShownInCanvas,
                keepAction: keepAction,
                contextAction: contextAction,
                onOpenInCanvas: { artifact in
                    NotificationCenter.default.post(
                        name: .mokunPinCanvasArtifact,
                        object: nil,
                        userInfo: ["path": artifact.path, "sessionId": sessionId ?? ""]
                    )
                }
            )
        }
        .transition(.move(edge: .trailing).combined(with: .opacity))
    }
}

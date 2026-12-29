import SwiftUI

/// "Delete “<chat>”?" for a chat that owns files: each file is marked as staying (saved to the project) or going
/// with the chat, the ones that go can be saved first, and the destructive button names how many files it deletes.
struct ChatDeleteSheet: View {
    let chatTitle: String
    let model: ChatDeleteFilesModel
    let sessionId: String
    let dismiss: @MainActor @Sendable () -> Void
    let onDelete: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        MokunAlertCard(
            title: LocalizedStringResource("Delete “\(chatTitle)”?"), action: .sessionDelete, dismiss: dismiss
        ) {
            Button(role: .destructive, action: onDelete) { Text(verbatim: model.deleteTitle) }
            Button("Cancel", role: .cancel) {}
        } message: {
            VStack(alignment: .leading, spacing: 10) {
                fileList
                if let failure = model.failure {
                    Text(failure)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var fileList: some View {
        ScrollView {
            VStack(spacing: 0) {
                ForEach(model.files) { file in
                    if file.id != model.files.first?.id { MokunDivider() }
                    row(file)
                }
            }
        }
        .frame(maxHeight: 220)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
        )
    }

    private func row(_ file: ChatDeleteFilesModel.File) -> some View {
        let kind = InspectorArtifact.Kind.forExtension((file.sampleName as NSString).pathExtension)
        return HStack(spacing: 10) {
            MokunIconTile(systemImage: kind.icon, size: 24, tint: kind.tileTint)
            Text(file.name)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
            Spacer(minLength: 8)
            if file.isKept {
                MokunChip(tone: .accent, size: .compact) { Text("Stays in the project") }
            } else {
                Text("will be deleted with this chat")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                if file.canKeep {
                    InspectorPillButton(title: FileSaveTarget.project.actionTitle, systemImage: FileSaveTarget.actionSymbol) {
                        Task { await model.keep(file, sessionId: sessionId, provider: apiService) }
                    }
                    .fixedSize()
                    .disabled(model.keepingId != nil)
                    .opacity(model.keepingId == nil ? 1 : 0.5)
                }
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 38)
        .accessibilityElement(children: .combine)
    }
}

import SwiftUI

/// The project's recently-deleted files as a list: what each was, where it came from, when it went and until
/// when the runtime keeps it, with Restore and Delete now. The retention is the runtime's (`expiresAt`).
struct LibraryDeletedList: View {
    let files: [DeletedProjectFile]
    /// Chat titles by chat id, for entries a chat kept.
    let chatTitles: [String: String]
    let isBusy: Bool
    let onRestore: (DeletedProjectFile) -> Void
    let onPurge: (DeletedProjectFile) -> Void

    private enum Column {
        static let icon: CGFloat = 28
        static let from: CGFloat = 190
        static let deleted: CGFloat = 90
        static let forGood: CGFloat = 190
        static let actions: CGFloat = 190
        static let gap: CGFloat = 12
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            ForEach(files) { file in
                MokunDivider()
                row(file)
            }
        }
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous))
    }

    private var header: some View {
        HStack(spacing: Column.gap) {
            Color.clear.frame(width: Column.icon, height: 1)
            Text("Name").frame(maxWidth: .infinity, alignment: .leading)
            Text("From").frame(width: Column.from, alignment: .leading)
            Text("Deleted").frame(width: Column.deleted, alignment: .leading)
            Color.clear.frame(width: Column.forGood, height: 1)
            Color.clear.frame(width: Column.actions, height: 1)
        }
        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
        .foregroundStyle(MokunTheme.inkMuted)
        .padding(.horizontal, 12)
        .frame(height: MokunControlSize.row)
        .accessibilityElement(children: .combine)
    }

    private func row(_ file: DeletedProjectFile) -> some View {
        let kind = InspectorArtifact.Kind.forExtension(URL(fileURLWithPath: file.name).pathExtension)
        let title = (file.keptBy ?? originChat(file)).map { chatTitles[$0] ?? LibraryOriginWording.untitledChat }
        return HStack(spacing: Column.gap) {
            MokunIconTile(systemImage: kind.icon, size: Column.icon, tint: kind.tileTint)
            Text(file.name)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(LibraryOriginWording.text(file.origin ?? file.keptBy.map { .chat(sessionId: $0) }, chatTitle: title) ?? "")
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(width: Column.from, alignment: .leading)
            Text(LibraryDates.relative(file.deletedAt.timeIntervalSince1970 * 1000))
                .lineLimit(1)
                .frame(width: Column.deleted, alignment: .leading)
            Text("Deleted for good on \(file.expiresAt.formatted(date: .abbreviated, time: .omitted))")
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(width: Column.forGood, alignment: .leading)
            HStack(spacing: 6) {
                Button("Restore") { onRestore(file) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                Button("Delete now…", role: .destructive) { onPurge(file) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            .disabled(isBusy)
            .frame(width: Column.actions, alignment: .trailing)
        }
        .font(MokunType.chrome(MokunType.caption, weight: .medium))
        .foregroundStyle(MokunTheme.inkMuted)
        .padding(.horizontal, 12)
        .frame(height: 44)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(file.name), deleted for good on \(file.expiresAt.formatted(date: .abbreviated, time: .omitted))")
    }

    private func originChat(_ file: DeletedProjectFile) -> String? {
        if case .chat(let id) = file.origin { return id }
        return nil
    }
}

extension View {
    /// "Delete “name” for good?" for an entry of the recently-deleted list.
    func deletedFilePurgeAlert(_ file: Binding<DeletedProjectFile?>, onPurge: @escaping (DeletedProjectFile) -> Void) -> some View {
        mokunAlert(
            LocalizedStringResource("Delete “\(file.wrappedValue?.name ?? "")” for good?"), action: .libraryRemove,
            isPresented: Binding(get: { file.wrappedValue != nil }, set: { if !$0 { file.wrappedValue = nil } }),
            presenting: file.wrappedValue
        ) { value in
            Button("Delete now", role: .destructive) { onPurge(value) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It is erased from the project and cannot be restored.")
        }
    }
}

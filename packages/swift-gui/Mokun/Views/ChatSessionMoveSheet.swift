import SwiftUI

/// "Move to project…": choose where one chat goes, read what the move does, optionally take its memories along.
/// The runtime decides whether the move may happen; a refusal shows here in plain words.
struct ChatSessionMoveSheet: View {
    let draft: ChatSessionMoveModel.Draft
    let projects: [ChatProject]
    let isMoving: Bool
    let failureText: String?
    let onSelect: (String) -> Void
    let onCopyMemories: (Bool) -> Void
    let onCancel: () -> Void
    let onMove: () -> Void

    private var targets: [ChatProject] {
        ChatSessionMoveModel.targets(excluding: draft.sourceProjectId, from: projects)
    }
    private var source: ChatProject? { projects.first { $0.id == draft.sourceProjectId } }
    private var target: ChatProject? { projects.first { $0.id == draft.targetProjectId } }
    private var sourceName: String { source.map(ChatSessionMoveModel.name(of:)) ?? String(localized: "Chats") }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Move “\(SessionListCatalog.displayTitle(for: draft.session))” to…")
                .font(MokunType.chrome(MokunType.heading, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(2)
                .accessibilityAddTraits(.isHeader)

            ScrollView {
                VStack(spacing: 2) {
                    ForEach(targets) { project in
                        targetRow(project)
                    }
                }
            }
            .frame(maxHeight: 216)

            VStack(alignment: .leading, spacing: 6) {
                Text("What happens")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                bullet("From your next message it follows that project’s instructions, knowledge and memory.")
                bullet("Files saved in the project and its memories stay in \(sourceName).")
            }

            if let target, !target.isSharedChatSpace {
                Toggle(isOn: Binding(get: { draft.copyMemories }, set: { onCopyMemories($0) })) {
                    Text("Also copy this chat’s memories to \(target.name)")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.ink)
                }
                .toggleStyle(.mokunCheckbox)
            }

            if let failureText {
                Text(failureText)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                Spacer()
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                    .disabled(isMoving)
                Button("Move chat", action: onMove)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .disabled(target == nil || isMoving)
            }
            .mokunActionRow()
        }
        .padding(24)
        .frame(width: 440)
        .shellWindowBackground()
    }

    private func targetRow(_ project: ChatProject) -> some View {
        let isSelected = project.id == draft.targetProjectId
        return Button { onSelect(project.id) } label: {
            HStack(spacing: 10) {
                ProjectIconBadge(
                    iconId: PhosphorIcons.displayId(for: project),
                    colorId: project.color,
                    size: ProjectTreeMetrics.badgeSize,
                    glyphSize: MokunIconSize.tiny
                )
                Text(project.isSharedChatSpace ? String(localized: "Chats · no project") : project.name)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 0)
                if isSelected {
                    MokunCheckBadge()
                }
            }
            .padding(.horizontal, 8)
            .frame(height: MokunControlSize.row)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(project.isSharedChatSpace ? String(localized: "Chats · no project") : project.name)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func bullet(_ text: LocalizedStringKey) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("•")
                .accessibilityHidden(true)
            Text(text)
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(MokunType.chrome(MokunType.body))
        .foregroundStyle(MokunTheme.inkSecondary)
    }
}

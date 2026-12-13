import SwiftUI

struct McpProjectTrustDialogView: View {
    let server: PendingMcpServerInfo
    let isMutating: Bool
    let mutationError: String?
    let onTrust: () -> Void
    let onBlock: () -> Void
    let onNotNow: () -> Void

    @State private var acknowledgedRisks = false

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "exclamationmark.shield",
            tint: MokunTheme.warning,
            title: String(localized: "Trust custom connector?"),
            subtitle: server.name
        ) {
            overview
            commandCard
            sourceCard
            riskCard

            if !server.reservedName {
                Toggle(isOn: $acknowledgedRisks) {
                    Text("I understand this connector can run commands and access data on my Mac")
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                }
                .toggleStyle(.mokunRow)
            }

            if let mutationError {
                Label(mutationError, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        } footer: {
            footer
        }
    }

    private var overview: some View {
        Text(explanation)
        .font(MokunType.chrome(MokunType.body))
        .foregroundStyle(MokunTheme.inkSecondary)
        .fixedSize(horizontal: false, vertical: true)
    }

    private var explanation: String {
        if server.reservedName {
            return String(localized: "This project defines a custom connector named like one of Mokun's built-in connectors. A project cannot replace a built-in connector, so Mokun will not start it. Rename it in the repository, or block it for this project.")
        }
        if server.replacesGlobal {
            return String(localized: "This project defines a custom connector with the same name as one for all your chats, but it launches differently. Mokun keeps running the one for all your chats until you trust this one. Trust applies to this project and exactly this launch; any change asks again.")
        }
        return String(localized: "This project defines a custom connector that Mokun will not start until you trust it. Trust applies to this project and exactly this launch; any change asks again.")
    }

    private var commandCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            fieldLabel(server.transportLabel, systemImage: "terminal")
            Text(server.commandSummary)
                .font(MokunType.mono(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(10)
                .background(
                    MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
                    in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                )
        }
    }

    private var sourceCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            fieldLabel(server.sourceKindLabel, systemImage: "doc.text")
            Text(server.sourcePath)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .textSelection(.enabled)
        }
    }

    private func fieldLabel(_ title: String, systemImage: String) -> some View {
        Label {
            Text(title).font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
        } icon: {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
        }
        .foregroundStyle(MokunTheme.inkMuted)
    }

    private var riskCard: some View {
        MokunNoticeCard(tone: .warning, title: String(localized: "Security"), systemImage: "exclamationmark.shield") {
            Text("Custom connectors (MCP servers) can run subprocesses, read files, and call network services with your user permissions. Only trust connectors from sources you recognize. Blocking hides this connector for the current project.")
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder
    private var footer: some View {
        Button {
            acknowledgedRisks = false
            onBlock()
        } label: {
            Text("Block for project").foregroundStyle(MokunTheme.danger)
        }
        .buttonStyle(MokunSecondaryButtonStyle())
        .disabled(isMutating)

        Spacer()

        Button("Not now", action: onNotNow)
            .buttonStyle(MokunSecondaryButtonStyle())
            .keyboardShortcut(.cancelAction)
            .disabled(isMutating)

        if !server.reservedName {
            Button(isMutating ? String(localized: "Working…") : String(localized: "Trust connector")) {
                onTrust()
            }
            .buttonStyle(MokunPrimaryButtonStyle())
            .disabled(!acknowledgedRisks || isMutating || server.launchDigest == nil)
            .keyboardShortcut(.defaultAction)
        }
    }
}

struct McpProjectTrustNotice: View {
    let pendingCount: Int
    let onReview: () -> Void

    var body: some View {
        MokunNoticeCard(
            tone: .warning,
            title: String(localized: "Project connectors need trust"),
            systemImage: "exclamationmark.shield",
            content: {
                MokunNoticeText(String(localized: "\(pendingCount) connectors are waiting for your approval before Mokun can start them."))
            },
            trailing: {
                Button("Review", action: onReview)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            }
        )
    }
}

import SwiftUI

/// One question about every connector the open project wants to start: nothing is ticked beforehand.
struct McpProjectTrustDialogView: View {
    let servers: [PendingMcpServerInfo]
    let isMutating: Bool
    let mutationError: String?
    let onStart: ([PendingMcpServerInfo]) -> Void
    let onBlock: ([PendingMcpServerInfo]) -> Void
    let onNotNow: () -> Void

    @State private var ticked: Set<String> = []

    private var chosen: [PendingMcpServerInfo] { servers.filter { ticked.contains($0.name) } }
    private var unticked: [PendingMcpServerInfo] { servers.filter { !ticked.contains($0.name) } }

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "exclamationmark.shield",
            tint: MokunTheme.warning,
            title: String(localized: "Start this project's connectors?")
        ) {
            Text("They run on your Mac with your permissions. Tick the ones you know; a change to what one starts asks again.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            VStack(alignment: .leading, spacing: 14) {
                ForEach(servers) { server in
                    McpProjectTrustRow(server: server, isTicked: tick(server.name))
                        .disabled(isMutating || server.launchDigest == nil)
                }
            }

            ForEach(PendingMcpServerInfo.declaringFiles(of: servers), id: \.self) { path in
                Label(path, systemImage: "doc.text")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .textSelection(.enabled)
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

    private func tick(_ name: String) -> Binding<Bool> {
        Binding(
            get: { ticked.contains(name) },
            set: { isOn in if isOn { ticked.insert(name) } else { ticked.remove(name) } }
        )
    }

    @ViewBuilder
    private var footer: some View {
        Button {
            onBlock(unticked)
        } label: {
            Text("Block unticked").foregroundStyle(MokunTheme.danger)
        }
        .buttonStyle(MokunSecondaryButtonStyle())
        .disabled(isMutating || unticked.isEmpty)

        Spacer()

        Button("Not now", action: onNotNow)
            .buttonStyle(MokunSecondaryButtonStyle())
            .keyboardShortcut(.cancelAction)
            .disabled(isMutating)

        Button(startTitle) { onStart(chosen) }
            .buttonStyle(MokunPrimaryButtonStyle())
            .disabled(isMutating || chosen.isEmpty)
            .keyboardShortcut(.defaultAction)
    }

    private var startTitle: String {
        if isMutating { return String(localized: "Working…") }
        return chosen.isEmpty
            ? String(localized: "Start connectors")
            : String(localized: "Start \(chosen.count) connectors")
    }
}

/// Name, what it starts and, where there is something to know, one line about it.
private struct McpProjectTrustRow: View {
    let server: PendingMcpServerInfo
    @Binding var isTicked: Bool

    var body: some View {
        Toggle(isOn: $isTicked) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: server.name)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                if let note {
                    Text(note)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
                // The repository's command never runs for a built-in name.
                if !server.reservedName {
                    Text(verbatim: server.startLine)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .toggleStyle(.mokunCheckbox)
    }

    private var note: String? {
        if !server.toolSurfaceChanged.isEmpty {
            return String(localized: "These tools changed since you allowed it and stay off until you tick it:")
        }
        if server.reservedName { return String(localized: "Built into Mokun: uses Mokun's own version") }
        if server.replacesGlobal { return String(localized: "Replaces your connector of the same name in this project") }
        return nil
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

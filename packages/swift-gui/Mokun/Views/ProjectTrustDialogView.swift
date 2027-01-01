import SwiftUI

/// One question about everything the open project wants to start: nothing is ticked beforehand.
struct ProjectTrustDialogView: View {
    /// The folder's name; nil where the project has none of its own.
    let projectName: String?
    let waiting: ProjectTrustChoice
    let found: ProjectExtras.Found
    let isMutating: Bool
    let mutationError: String?
    let onStart: (ProjectTrustChoice) -> Void
    let onBlock: (ProjectTrustChoice) -> Void
    let onLater: () -> Void

    @State private var tickedServers: Set<String> = []
    @State private var tickedHooks: Set<String> = []

    private var chosen: ProjectTrustChoice {
        waiting.filter(server: { tickedServers.contains($0.name) }, hook: { tickedHooks.contains($0.id) })
    }

    private var unticked: ProjectTrustChoice {
        waiting.filter(server: { !tickedServers.contains($0.name) }, hook: { !tickedHooks.contains($0.id) })
    }

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "exclamationmark.shield",
            tint: MokunTheme.warning,
            title: title
        ) {
            Text("They run on your Mac with your permissions. Tick what you know; a change to what starts asks again.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            if !waiting.servers.isEmpty {
                group(String(localized: "Connectors")) {
                    ForEach(waiting.servers) { server in
                        ProjectTrustRow(server: server, isTicked: tick(server.name, in: $tickedServers))
                            .disabled(isMutating || server.launchDigest == nil)
                    }
                }
            }
            if !waiting.hooks.isEmpty {
                group(String(localized: "Hooks (they run on their own)")) {
                    ForEach(waiting.hooks) { source in
                        ForEach(source.hooks) { hook in
                            ProjectTrustRow(hook: hook, isTicked: tick(hook.id, in: $tickedHooks))
                                .disabled(isMutating)
                        }
                    }
                }
            }
            if !found.lines.isEmpty {
                group(String(localized: "Ready already, starts nothing")) {
                    Text(verbatim: found.lines.joined(separator: " · "))
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }

            ForEach(waiting.declaringFiles, id: \.self) { path in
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

    private var title: String {
        guard let projectName else { return String(localized: "This project wants to start programs") }
        return String(localized: "“\(projectName)” wants to start programs")
    }

    private func group<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityAddTraits(.isHeader)
            content()
        }
    }

    private func tick(_ id: String, in ticked: Binding<Set<String>>) -> Binding<Bool> {
        Binding(
            get: { ticked.wrappedValue.contains(id) },
            set: { isOn in if isOn { ticked.wrappedValue.insert(id) } else { ticked.wrappedValue.remove(id) } }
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

        Button("Later", action: onLater)
            .buttonStyle(MokunSecondaryButtonStyle())
            .keyboardShortcut(.cancelAction)
            .disabled(isMutating)

        Button(isMutating ? String(localized: "Working…") : String(localized: "Allow ticked")) { onStart(chosen) }
            .buttonStyle(MokunPrimaryButtonStyle())
            .disabled(isMutating || chosen.isEmpty)
            .keyboardShortcut(.defaultAction)
    }
}

/// What it is, what it starts and, where there is something to know, one line about it.
private struct ProjectTrustRow: View {
    let title: String
    let note: String?
    let command: String?
    @Binding var isTicked: Bool

    init(server: PendingMcpServerInfo, isTicked: Binding<Bool>) {
        title = server.name
        note = Self.note(on: server)
        // The repository's command never runs for a built-in name.
        command = server.reservedName ? nil : server.startLine
        _isTicked = isTicked
    }

    init(hook: ProjectHook, isTicked: Binding<Bool>) {
        title = [hook.moment, hook.matcher].compactMap { $0 }.joined(separator: " · ")
        note = nil
        command = hook.command
        _isTicked = isTicked
    }

    var body: some View {
        Toggle(isOn: $isTicked) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                if let note {
                    Text(note)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
                if let command {
                    Text(verbatim: command)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .toggleStyle(.mokunCheckbox)
    }

    private static func note(on server: PendingMcpServerInfo) -> String? {
        if !server.toolSurfaceChanged.isEmpty {
            return String(localized: "These tools changed since you allowed it and stay off until you tick it:")
        }
        if server.reservedName { return String(localized: "Built into Mokun: uses Mokun's own version") }
        if server.replacesGlobal { return String(localized: "Replaces your connector of the same name in this project") }
        return nil
    }
}

struct ProjectTrustNotice: View {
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

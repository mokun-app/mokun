import SwiftUI

/// Per-project MCP server picker. Lists the Mac's configured servers and lets
/// the user toggle which are active for this project; the selection persists
/// and is sent as `chatMcpServers` with each message. Above it, a read-only
/// "Built in" section lists the fixed chat capability groups from
/// `toolDiagnostics.chatToolCatalog` (hidden when the runtime sends none).
struct McpPickerView: View {
    let projectId: String
    let projectName: String
    /// The project's workspace root — pulls in its own `.mokun/mcp.json` servers.
    var workspaceRoot: String? = nil
    /// Offered builtin capability groups — informational, not toggleable.
    var catalog: [ChatToolCatalogEntry] = []
    @EnvironmentObject var api: CompanionAPI
    @EnvironmentObject var mcp: McpSelectionStore

    @State private var servers: [McpServer] = []
    @State private var loaded = false

    var body: some View {
        Group {
            if !loaded {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if servers.isEmpty && catalog.isEmpty {
                CompanionEmptyState(
                    title: Text("No connectors"),
                    systemImage: "puzzlepiece.extension",
                    message: Text("Add connectors in the Mokun app on your \(HostKind.current.name). They'll appear here to enable per project.")
                )
            } else {
                List {
                    if !catalog.isEmpty {
                        builtInSection
                    }
                    Section {
                        if servers.isEmpty {
                            Text("No connectors. Add them in the Mokun app on your \(HostKind.current.name).")
                                .companionFont(CompanionTheme.chrome(CompanionType.label))
                                .foregroundStyle(CompanionTheme.inkMuted)
                                .listRowBackground(CompanionTheme.panelBackground)
                        }
                        ForEach(servers) { server in
                            Toggle(isOn: binding(for: server)) {
                                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                                    Text(server.name)
                                        .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .medium))
                                        .foregroundStyle(CompanionTheme.ink)
                                    Text(subtitle(server))
                                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                                        .foregroundStyle(CompanionTheme.inkMuted)
                                }
                            }
                            .tint(CompanionTheme.ink)
                            .listRowBackground(CompanionTheme.panelBackground)
                        }
                    } header: {
                        Text("Enabled for \(projectName)")
                            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .textCase(.uppercase)
                            .kerning(0.8)
                    } footer: {
                        Text("These connectors run on your \(HostKind.current.name). Only connectors enabled in the \(HostKind.current.name) settings appear here, and only the ones you turn on can be called from this project's chats.")
                            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                            .foregroundStyle(CompanionTheme.inkMuted)
                    }
                }
                .scrollContentBackground(.hidden)
            }
        }
        .task {
            servers = await api.listMcpServers(workspaceRoot: workspaceRoot)
                .filter { $0.enabled != false }
            loaded = true
        }
    }

    private var builtInSection: some View {
        Section {
            ForEach(catalog) { group in
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    Text(group.label)
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .medium))
                        .foregroundStyle(CompanionTheme.ink)
                    if let summary = group.summary, !summary.isEmpty {
                        Text(summary)
                            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                            .foregroundStyle(CompanionTheme.inkMuted)
                    }
                }
                .accessibilityElement(children: .combine)
                .listRowBackground(CompanionTheme.panelBackground)
            }
        } header: {
            Text("Built in")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .textCase(.uppercase)
                .kerning(0.8)
        } footer: {
            Text("Always available in this chat — nothing to enable.")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
    }

    private func binding(for server: McpServer) -> Binding<Bool> {
        Binding(
            get: { mcp.isEnabled(server.name, project: projectId) },
            set: { mcp.setEnabled($0, server: server.name, project: projectId) }
        )
    }

    private func subtitle(_ server: McpServer) -> String {
        var parts: [String] = []
        if let t = server.transport, !t.isEmpty { parts.append(t) }
        if server.bundled == true { parts.append(String(localized: "bundled")) }
        else if let s = server.scope { parts.append(s) }
        return parts.joined(separator: " · ")
    }
}

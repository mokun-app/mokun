// MCPServerRow.swift
// One configured MCP server in the MCP settings list, plus its reconnect control.

import SwiftUI

struct McpScopeBadge: View {
    let title: String
    let tint: Color

    var body: some View {
        Text(title)
            .font(MokunType.chrome(MokunType.badge, weight: .semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(tint.opacity(MokunOpacity.tint), in: RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
    }
}

struct McpServerRow: View {
    let server: McpServerInfo
    let onToggle: (Bool) -> Void
    let onEdit: (() -> Void)?
    let onDelete: (() -> Void)?
    var isReconnecting = false
    var onReconnect: (() -> Void)?
    /// A project's list: the switch is this project's, and the row names where it comes from.
    var inProject = false
    @State private var confirmDelete = false

    private var isActive: Bool { server.isActive(inProject: inProject) }
    private var needsReconnect: Bool { server.needsReconnect && isActive }

    /// Running → success, enabled but unreachable → warning, off → muted.
    private var statusColor: Color {
        if needsReconnect || server.signInStatus != nil { return MokunTheme.warning }
        return isActive ? MokunTheme.success : MokunTheme.inkMuted.opacity(0.3)
    }

    private var statusLine: String {
        if inProject && server.isOffInApp { return String(localized: "Off in the app") }
        if server.blocked == true { return String(localized: "Blocked by you") }
        return server.signInStatus ?? server.connectFailure ?? server.transport.uppercased()
    }

    var body: some View {
        HStack(spacing: 12) {
            Circle()
                .fill(statusColor)
                .frame(width: 8, height: 8)
                .frame(width: 22)
                .help(needsReconnect ? String(localized: "Enabled, not connected") : (isActive ? String(localized: "Enabled") : String(localized: "Disabled")))

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(server.name)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    if inProject {
                        McpScopeBadge(title: server.origin.label, tint: MokunTheme.inkSecondary)
                    }
                    if server.isBundled {
                        McpScopeBadge(
                            title: server.isCodeOnlyBundled
                                ? String(localized: "CODE", comment: "Capsule badge on an MCP server row")
                                : String(localized: "BUNDLED", comment: "Capsule badge on an MCP server row"),
                            tint: MokunTheme.inkSecondary
                        )
                    }
                }

                if let cmd = server.command {
                    Text(([cmd] + (server.args ?? [])).joined(separator: " "))
                        .font(MokunType.mono(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                } else if let url = server.url {
                    Text(url)
                        .font(MokunType.mono(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }

                Text(statusLine)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .help(server.connectFailure ?? "")
            }

            Spacer()

            Toggle("", isOn: Binding(
                get: { inProject ? server.projectSwitchOn : server.enabled },
                set: { onToggle($0) }
            ))
            .disabled(inProject && server.isOffInApp)
            .labelsHidden()
            .toggleStyle(.mokunSwitch)
            .controlSize(.small)
            .accessibilityLabel("Enable \(server.name)")

            if server.signInStatus != nil, let onReconnect {
                McpSignInAgainButton(isReconnecting: isReconnecting, action: onReconnect)
            } else if (needsReconnect || isReconnecting), let onReconnect {
                McpReconnectButton(isReconnecting: isReconnecting, action: onReconnect)
            }

            if let onEdit {
                MokunToolbarButton(
                    systemImage: MokunSymbol.edit,
                    help: .verbatim(server.isBundled ? String(localized: "Tools") : String(localized: "Edit connector")),
                    action: onEdit
                )
            }

            if onDelete != nil {
                MokunToolbarButton(systemImage: "trash", help: "Delete connector") {
                    confirmDelete = true
                }
            }
        }
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .mokunContextMenu {
            if let onEdit {
                Button(server.isBundled ? String(localized: "Tools…") : String(localized: "Edit…"), action: onEdit)
            }
            if onDelete != nil {
                Button("Delete…", role: .destructive) { confirmDelete = true }
            }
        }
        .mokunAlert("Delete \(server.name)?", action: .mcpServerDelete, isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete connector", role: .destructive) {
                onDelete?()
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(server.isGlobal
                ? String(localized: "This removes the connector from all chats, revokes any saved sign-in, and reloads its tools.")
                : String(localized: "This removes the connector from this project, revokes any saved sign-in, and reloads its tools."))
        }
    }
}

/// The only way back for a connector whose sign-in must be redone: it runs the reconnect that may open the browser.
struct McpSignInAgainButton: View {
    let isReconnecting: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if isReconnecting {
                MokunSpinner(size: .mini)
            } else {
                Text("Sign in again")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            }
        }
        .buttonStyle(.mokunPressable)
        .disabled(isReconnecting)
    }
}

struct McpReconnectButton: View {
    let isReconnecting: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if isReconnecting {
                MokunSpinner(size: .mini)
            } else {
                MokunSymbolImage(name: "arrow.clockwise", pointSize: MokunIconSize.control, weight: .semibold)
            }
        }
        .buttonStyle(MokunIconButtonStyle())
        .disabled(isReconnecting)
        .help("Reconnect connector")
        .accessibilityLabel("Reconnect connector")
    }
}

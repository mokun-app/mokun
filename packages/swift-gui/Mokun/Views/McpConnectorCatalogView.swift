import SwiftUI
import AppKit

/// The ready-made connectors, above the user's own. Connect uses the
/// existing add-server path; it does not pin tools on a chat prefix.
struct McpConnectorCatalogView: View {
    let connectors: [McpConnectorCatalogEntry]
    let connectingId: String?
    var servers: [McpServerInfo] = []
    let onConnect: (McpConnectorCatalogEntry) -> Void

    private let columns = [
        GridItem(.adaptive(minimum: 280, maximum: 400), spacing: 12)
    ]

    var body: some View {
        if !connectors.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center, spacing: 10) {
                    MokunIconTile(systemImage: MokunSymbol.mcp)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Ready-made")
                            .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Text("Connect opens the service’s own sign-in in your browser. Mokun then uses it when a task needs it.")
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                }

                LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
                    ForEach(connectors) { connector in
                        McpConnectorCard(
                            connector: connector,
                            isConnecting: connectingId == connector.id,
                            isInstalled: McpConnectorCatalogEntry.isInstalled(
                                connector,
                                among: servers
                            ),
                            onConnect: { onConnect(connector) }
                        )
                    }
                }
            }
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.vertical, 14)
        }
    }
}

private struct McpConnectorCard: View {
    let connector: McpConnectorCatalogEntry
    let isConnecting: Bool
    let isInstalled: Bool
    let onConnect: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 10) {
                McpBrandIcon(svg: connector.iconSvg, fallbackSystemImage: connector.systemImage)
                Text(connector.title)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 0)
            }

            Text(connector.subtitle)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)

            if isInstalled && !isConnecting {
                Text("Connected")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.success)
                    .frame(maxWidth: .infinity, minHeight: 32)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                            .fill(MokunTheme.success.opacity(MokunOpacity.tint))
                    )
                    .accessibilityLabel("\(connector.title) connected")
            } else {
                Button(action: onConnect) {
                    Group {
                        if isConnecting {
                            MokunSpinner()
                        } else {
                            Text("Connect")
                                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        }
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                .disabled(isConnecting)
                .help("Add this connector for all chats, then sign in when Mokun connects")
            }
        }
        .padding(12)
        .frame(minHeight: 118, alignment: .topLeading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                )
        )
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(connector.title), \(connector.subtitle)")
    }
}

/// The connector's own mark on a white tile; reused by the onboarding grid.
struct McpBrandIcon: View {
    let svg: String
    let fallbackSystemImage: String

    var body: some View {
        ZStack {
            // Brand marks are drawn for a white tile in both appearances.
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(Color.white)
            if let image = nsImageFromSvg(svg) {
                Image(nsImage: image)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .padding(6)
            } else {
                MokunSymbolImage(name: fallbackSystemImage, pointSize: MokunIconSize.toolbar, weight: .semibold)
                    .foregroundStyle(MokunTheme.accent)
            }
        }
        .frame(width: 36, height: 36)
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 1)
        )
    }
}

private func nsImageFromSvg(_ svg: String) -> NSImage? {
    let trimmed = svg.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed.hasPrefix("<svg"), let data = trimmed.data(using: .utf8) else { return nil }
    return NSImage(data: data)
}

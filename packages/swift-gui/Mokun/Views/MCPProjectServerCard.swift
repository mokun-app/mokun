import SwiftUI

/// A project's one list of connectors, the app's and its own, in a single floating card with inset hairlines.
struct McpProjectServerCard<Row: View>: View {
    let servers: [McpServerInfo]
    @ViewBuilder let row: (McpServerInfo) -> Row

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("In this project")
                .mokunSectionTitle()
            VStack(spacing: 0) {
                ForEach(Array(servers.enumerated()), id: \.element.id) { index, server in
                    if index > 0 {
                        MokunDivider(strength: .section)
                            .padding(.leading, 32)
                    }
                    row(server)
                }
            }
            .padding(.horizontal, 12)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            )
        }
    }
}

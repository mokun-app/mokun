import SwiftUI

/// Find in page: query, hit count, next / previous, Esc clears.
struct BrowserFindBar: View {
    let tools: BrowserPageToolsStore
    let sessionId: String?
    @State private var query = ""
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 6) {
            TextField("Find in page", text: $query)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .focused($focused)
                .onSubmit { tools.find(query, direction: "next", sessionId: sessionId) }
                .onChange(of: query) { _, value in tools.find(value, direction: "next", sessionId: sessionId) }
                .onKeyPress(.escape) {
                    tools.closeFind(sessionId: sessionId)
                    return .handled
                }
                .padding(.horizontal, 10)
                .frame(height: MokunControlSize.toolbarButton)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                        .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                )
            Text(summary)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .monospacedDigit()
            MokunToolbarButton(systemImage: "chevron.up", help: "Previous match") {
                tools.find(query, direction: "previous", sessionId: sessionId)
            }
            .disabled(tools.findCount == 0)
            MokunToolbarButton(systemImage: "chevron.down", help: "Next match") {
                tools.find(query, direction: "next", sessionId: sessionId)
            }
            .disabled(tools.findCount == 0)
            MokunToolbarButton(systemImage: "xmark", help: "Close find") {
                tools.closeFind(sessionId: sessionId)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 4)
        .mokunFocusOnAppear { focused = true }
        .onChange(of: tools.findFocusRevision) { focused = true }
    }

    private var summary: String {
        if query.isEmpty { return "" }
        return tools.findCount == 0
            ? String(localized: "No matches")
            : String(localized: "\(tools.findCurrent) of \(tools.findCount)")
    }
}

/// The page zoom, shown once it is not 100 %; click to reset.
struct BrowserZoomChip: View {
    let zoom: Double
    let onReset: () -> Void

    var body: some View {
        Button(action: onReset) {
            Text(BrowserPaneZoom.label(zoom))
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .monospacedDigit()
                .padding(.horizontal, 8)
                .frame(height: MokunControlSize.toolbarButton)
        }
        .buttonStyle(.plain)
        .help(String(localized: "Actual size"))
    }
}

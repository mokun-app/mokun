// McpServerEditorPanel.swift
// Add / edit card above the MCP server list (JSON editor, per-tool switches).

import AppKit
import SwiftUI

struct McpServerEditorPanel: View {
    let title: String
    let subtitle: String
    let primaryActionTitle: String
    @Binding var jsonText: String
    @Binding var error: String?
    @Binding var isAdding: Bool
    @Binding var saveGlobal: Bool
    let showsScopeToggle: Bool
    var showsJsonEditor: Bool = true
    var tools: [McpServerToolInfo] = []
    var serverEnabled: Bool = false
    var serverConnected: Bool = false
    var connectFailure: String? = nil
    var isRefreshingTools: Bool = false
    var onToggleTool: ((String, Bool) -> Void)?
    /// Edit panel of a non-bundled stdio server only.
    var startInProject: Binding<Bool>?
    var isReconnecting = false
    var onReconnect: (() -> Void)?
    /// Add panel only: side-effect-free `probeMcpServer` for the pasted JSON.
    var onTestConnection: (() -> Void)?
    var isTestingConnection = false
    var probeSummary: McpProbeSummary?
    /// Add panel only: pick a `.mcpb` bundle instead of pasting text.
    var onOpenBundle: (() -> Void)?
    var placeholder = McpServerEditorPanel.jsonPlaceholder
    let onAdd: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 10) {
                MokunIconTile(systemImage: showsJsonEditor ? "curlybraces" : MokunSymbol.mcp)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Text(subtitle)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                if let onReconnect {
                    McpReconnectButton(isReconnecting: isReconnecting, action: onReconnect)
                }
                MokunToolbarButton(systemImage: "xmark", help: "Close", action: onDismiss)
            }

            if showsJsonEditor {
                PlainCodeTextEditor(text: $jsonText)
                    .frame(height: 120)
                    .padding(6)
                    .background(
                        MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid),
                        in: RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
                    .overlay(alignment: .topLeading) {
                        if jsonText.isEmpty {
                            Text(verbatim: placeholder)
                            .font(MokunType.mono(MokunType.body))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .padding(10)
                            .allowsHitTesting(false)
                        }
                    }
            }

            if onToggleTool != nil {
                McpServerToolToggleList(
                    tools: tools,
                    serverEnabled: serverEnabled,
                    serverConnected: serverConnected,
                    connectFailure: connectFailure,
                    isRefreshing: isRefreshingTools,
                    onToggle: onToggleTool
                )
            }

            if let startInProject {
                Toggle(isOn: startInProject) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Start in project folder")
                            .font(MokunType.chrome(MokunType.sectionTitle, weight: .medium))
                        Text("Only for servers that need the project as their working folder. Files in the project can then influence how the server starts.")
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .toggleStyle(.mokunRow)
            }

            if showsScopeToggle {
                Toggle(isOn: $saveGlobal) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Save for all chats")
                            .font(MokunType.chrome(MokunType.sectionTitle, weight: .medium))
                        Text(SurfaceModeCapabilities.mcpGlobalDetail)
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
                .toggleStyle(.mokunRow)
            }

            if let err = error {
                Label(err, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
            }

            if let probeSummary {
                McpProbeSummaryView(summary: probeSummary)
            }

            if showsJsonEditor {
                HStack {
                    if let onOpenBundle {
                        Button(String(localized: "Open .mcpb…", comment: "MCP add panel: choose a bundle file"), action: onOpenBundle)
                            .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                            .help("Install an MCP bundle file (.mcpb or .dxt)")
                    }
                    Spacer()
                    if let onTestConnection {
                        Button(isTestingConnection ? String(localized: "Testing…") : String(localized: "Test connection"), action: onTestConnection)
                            .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                            .disabled(
                                jsonText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                    || isTestingConnection
                            )
                            .help("Check reachability, sign-in and OAuth support without saving anything")
                    }
                    Button(primaryActionTitle, action: onAdd)
                        .buttonStyle(MokunPrimaryButtonStyle())
                        .disabled(jsonText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isAdding)
                }
            }
        }
        .padding(16)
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

extension McpServerEditorPanel {
    static let jsonPlaceholder = """
    {
      "mcpServers": {
        "my-server": {
          "command": "node",
          "args": ["/path/to/server.js"]
        }
      }
    }
    """

    /// What the add panel reads besides JSON (runtime `parsePastedMcpText`).
    static let pastePlaceholder = """
    https://mcp.example.com/mcp
    claude mcp add my-server -- npx -y my-mcp-server
    { "mcpServers": { … } }
    """
}

/// Runtime-authored "Test connection" result: headline + plain lines.
struct McpProbeSummaryView: View {
    let summary: McpProbeSummary

    private var toneColor: Color {
        switch summary.tone {
        case "ok": return MokunTheme.success
        case "attention": return MokunTheme.warning
        default: return MokunTheme.danger
        }
    }

    private var toneSymbol: String {
        switch summary.tone {
        case "ok": return "checkmark.circle.fill"
        case "attention": return "exclamationmark.circle.fill"
        default: return "xmark.octagon.fill"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(summary.headline, systemImage: toneSymbol)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(toneColor)
            ForEach(Array(summary.lines.enumerated()), id: \.offset) { _, line in
                Text(line)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(
            MokunTheme.panelMuted.opacity(MokunOpacity.faint),
            in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        )
        .accessibilityElement(children: .combine)
    }
}

struct McpServerToolToggleList: View {
    let tools: [McpServerToolInfo]
    var serverEnabled: Bool = false
    var serverConnected: Bool = false
    var connectFailure: String? = nil
    var isRefreshing: Bool = false
    let onToggle: ((String, Bool) -> Void)?

    /// Cap so a large tool catalog stays inside the editor instead of
    /// stretching the MCP tab and crushing the server list.
    private static let maxToolListHeight: CGFloat = 280
    private static let estimatedRowHeight: CGFloat = 44

    private var toolListHeight: CGFloat {
        min(CGFloat(tools.count) * Self.estimatedRowHeight, Self.maxToolListHeight)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Tools")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            if isRefreshing && tools.isEmpty {
                MokunSpinner()
                    .padding(.vertical, 4)
            } else if tools.isEmpty {
                Text(emptyToolsMessage)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
            } else {
                ScrollView(.vertical, showsIndicators: true) {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(tools) { tool in
                            HStack(alignment: .top, spacing: 10) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(tool.name)
                                        .font(MokunType.mono(MokunType.body))
                                        .foregroundStyle(MokunTheme.ink)
                                    if !tool.description.isEmpty {
                                        Text(tool.description)
                                            .font(MokunType.chrome(MokunType.body))
                                            .foregroundStyle(MokunTheme.inkMuted)
                                            .lineLimit(2)
                                    }
                                }
                                Spacer(minLength: 8)
                                Toggle("", isOn: Binding(
                                    get: { tool.enabled },
                                    set: { onToggle?(tool.name, $0) }
                                ))
                                .labelsHidden()
                                .toggleStyle(.mokunSwitch)
                                .controlSize(.mini)
                                .accessibilityLabel(tool.name)
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }
                .frame(height: toolListHeight)
            }
        }
        .padding(10)
        .background(
            MokunTheme.panelMuted.opacity(MokunOpacity.faint),
            in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        )
    }

    private var emptyToolsMessage: String {
        if serverEnabled && !serverConnected {
            if let connectFailure { return connectFailure }
            return String(localized: "Mokun could not connect to this connector, so its tools cannot be listed yet. Check the command or URL, then toggle the connector off and on.")
        }
        return String(localized: "Enable and connect this connector to list its tools, then turn off the ones you do not need.")
    }
}

// MARK: - Plain code editor (no smart quotes / autocorrect)

private struct PlainCodeTextEditor: NSViewRepresentable {
    @Binding var text: String

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = false
        scroll.autohidesScrollers = true
        scroll.borderType = .noBorder
        scroll.drawsBackground = false

        let tv = PlainCodeNSTextView()
        tv.delegate = context.coordinator
        tv.isRichText = false
        tv.allowsUndo = true
        tv.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
        tv.textColor = NSColor(MokunTheme.ink)
        tv.backgroundColor = .clear
        tv.isVerticallyResizable = true
        tv.isHorizontallyResizable = false
        tv.textContainerInset = NSSize(width: 2, height: 2)
        tv.textContainer?.widthTracksTextView = true
        tv.textContainer?.lineFragmentPadding = 2
        tv.string = text

        scroll.documentView = tv
        context.coordinator.textView = tv
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        guard let tv = scroll.documentView as? PlainCodeNSTextView else { return }
        tv.disableTextSubstitutions()
        if tv.string != text {
            tv.string = text
            tv.forgetTyping()
        }
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: PlainCodeTextEditor
        weak var textView: NSTextView?

        init(parent: PlainCodeTextEditor) {
            self.parent = parent
        }

        func textDidChange(_ notification: Notification) {
            guard let tv = notification.object as? NSTextView else { return }
            parent.text = tv.string
        }
    }
}

private final class PlainCodeNSTextView: NSTextView {
    override func becomeFirstResponder() -> Bool {
        let result = super.becomeFirstResponder()
        if result { disableTextSubstitutions() }
        return result
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        disableTextSubstitutions()
    }

    func disableTextSubstitutions() {
        isAutomaticQuoteSubstitutionEnabled = false
        isAutomaticDashSubstitutionEnabled = false
        isAutomaticTextReplacementEnabled = false
        isAutomaticSpellingCorrectionEnabled = false
        isContinuousSpellCheckingEnabled = false
        isGrammarCheckingEnabled = false
    }
}

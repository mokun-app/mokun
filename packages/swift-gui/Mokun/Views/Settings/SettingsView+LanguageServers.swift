import SwiftUI
import AppKit

/// The servers that matter here first: installed or used in this project. The rest of the catalog is one click away.
private struct LanguageServerList<Row: View>: View {
    let servers: [LspServerStatus]
    @ViewBuilder let row: (LspServerStatus) -> Row
    @State private var showsAll = false

    var body: some View {
        let inUse = servers.filter { $0.installed || $0.relevantForWorkspace }
        ForEach(showsAll ? servers : inUse) { server in
            row(server)
        }
        if inUse.count < servers.count {
            Button(showsAll ? String(localized: "Show fewer") : String(localized: "Show all \(servers.count)")) {
                withAnimation(MokunMotion.standard) { showsAll.toggle() }
            }
            .buttonStyle(MokunSecondaryButtonStyle())
        }
    }
}

extension SettingsView {
    // MARK: - Language Servers

    @ViewBuilder
    var languageServersSection: some View {
        settingsSection(String(localized: "Language servers")) {
            languageServerExplainer

            if languageServersLoading && languageServers.isEmpty {
                HStack(spacing: 8) {
                    MokunSpinner()
                    Text("Checking…")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
                .frame(minHeight: MokunControlSize.row)
            } else {
                LanguageServerList(servers: languageServers) { languageServerRow($0) }
            }

            if let message = languageServerMessage {
                settingsNote(message)
                    .task(id: message) {
                        try? await Task.sleep(for: .seconds(8))
                        if !Task.isCancelled, languageServerInstalling == nil { languageServerMessage = nil }
                    }
            }
        }
        .task { await loadLanguageServers() }
    }

    /// The "what is this, why do I care" row. Kept visible rather than behind
    /// the info popover: someone who does not know what a language server is
    /// has no reason to click an ⓘ next to the words. The popover carries the
    /// longer version for people who want it.
    private var languageServerExplainer: some View {
        SettingsRowText(
            title: String(localized: "What is this?"),
            detail: String(localized: "A language server is a background program that actually understands a language — the same thing that powers \"Go to definition\" in VS Code. With one installed, Mokun finds every real caller of a function instead of guessing from text search, and sees type errors right after an edit. Optional — without one Mokun falls back to text search and tells you it did. You only need the languages you actually write."),
            infoTitle: String(localized: "Language servers"),
            infoSections: [
                (
                    title: String(localized: "What it is"),
                    body: String(localized: "A small background program that understands one programming language — the same component behind \"Go to definition\" and red error underlines in VS Code. It speaks a standard protocol (LSP), so Mokun can start any of them.")
                ),
                (
                    title: String(localized: "Why Mokun wants one"),
                    body: String(localized: "Text search matches letters; a language server matches meaning. If two classes both have a method called handleClick, grep finds both and cannot tell you which one is called where. The server resolves the real binding, so Mokun finds every caller before it renames or deletes something — and reports type errors immediately after an edit instead of at the next build.")
                ),
                (
                    title: String(localized: "Where it comes from"),
                    body: String(localized: "If your project has its own server in node_modules, Mokun uses that one — its version matches your project. Otherwise Mokun uses the copy it installed for you. Nothing is installed globally, and nothing is bundled into the app, so a server is never stale or in conflict with your toolchain.")
                ),
                (
                    title: String(localized: "If you install nothing"),
                    body: String(localized: "Mokun still works. It falls back to text search and says so in the tool result rather than pretending a symbol has no callers.")
                )
            ]
        )
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func languageServerRow(_ server: LspServerStatus) -> some View {
        HStack(alignment: .center, spacing: 12) {
            Circle()
                .fill(server.installed ? MokunTheme.success : MokunTheme.inkMuted.opacity(MokunOpacity.faint))
                .frame(width: 8, height: 8)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(server.label)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    if server.relevantForWorkspace {
                        languageServerBadge(String(localized: "used in this project"))
                    }
                    if server.linterOnly {
                        languageServerBadge(String(localized: "diagnostics only"))
                    }
                }

                Text(languageServerDetail(server))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Spacer(minLength: 16)

            languageServerAction(server)
        }
        .frame(minHeight: MokunControlSize.row)
    }

    private func languageServerBadge(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            .padding(.horizontal, 6)
            .padding(.vertical, 1)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                    .strokeBorder(MokunTheme.borderSoft, lineWidth: 1)
            )
    }

    private func languageServerDetail(_ server: LspServerStatus) -> String {
        let types = server.fileTypes.prefix(5).joined(separator: " ")
        if server.installed {
            let origin = server.sourceLabel.map { " · \($0)" } ?? ""
            return "\(types)\(origin)"
        }
        if server.canInstallAutomatically {
            return String(localized: "\(types) · not installed")
        }
        return String(localized: "\(types) · ships with its toolchain: \(server.manualCommand ?? String(localized: "see docs"))")
    }

    @ViewBuilder
    private func languageServerAction(_ server: LspServerStatus) -> some View {
        if server.installed {
            Text("Ready")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.success)
        } else if server.canInstallAutomatically {
            Button {
                Task { await installLanguageServer(server) }
            } label: {
                if languageServerInstalling == server.id {
                    MokunSpinner()
                } else {
                    Text("Install")
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(languageServerInstalling != nil)
        } else {
            HStack(spacing: 6) {
                if let command = server.manualCommand {
                    Button {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(command, forType: .string)
                        languageServerMessage = String(localized: "Copied to clipboard: \(command)")
                    } label: {
                        Text("Copy command")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                }
                if let docs = server.docsURL, let url = URL(string: docs) {
                    Link(destination: url) {
                        MokunSymbolImage(name: "arrow.up.forward.square", pointSize: MokunIconSize.control, weight: .medium)
                    }
                    .buttonStyle(MokunIconButtonStyle())
                    .help("Open documentation")
                    .accessibilityLabel("Open documentation")
                }
            }
        }
    }

    // MARK: - Actions

    func loadLanguageServers() async {
        await viewModel.loadLanguageServers(apiService: apiService)
    }

    func installLanguageServer(_ server: LspServerStatus) async {
        await viewModel.installLanguageServer(server, apiService: apiService)
    }
}

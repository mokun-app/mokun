import SwiftUI

extension SettingsView {
    // MARK: - Allowed Commands (app-wide)

    @ViewBuilder
    func allowedCommandsSection(_ s: AppSettings) -> some View {
        settingsSection(String(localized: "Allowed commands")) {
            if s.allowedCommands.isEmpty {
                SettingsRow(
                    title: String(localized: "No commands allowed"),
                    detail: String(localized: "Every shell command will require approval.")
                )
            } else {
                AllowedCommandsGrid(
                    commands: s.allowedCommands,
                    onRemove: { cmd in
                        Task { await removeAllowedCommand(cmd) }
                    }
                )
            }
            settingsNote(String(localized: "Commands that start with one of these prefixes run without asking; everything else shows an approval dialog. Outside the sandbox, destructive commands (like rm -rf) always ask, even if allowed here; inside it they run and can be undone with Restore checkpoint."))

            SettingsRow(title: SettingsRowLabel.addPrefix.title) {
                HStack(spacing: 8) {
                    TextField("e.g. npm test, git status", text: syncField(\.newCommandText))
                        .settingsTextFieldChrome()
                        .frame(width: SettingsMetrics.fieldWidth)
                        .onSubmit { addCommand() }
                    Button("Add") { addCommand() }
                        .buttonStyle(MokunSecondaryButtonStyle())
                        .disabled(newCommandText.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            settingsNote(String(localized: "Choosing “Always allow” in an approval dialog adds the prefix here. A project can skip approvals entirely in its own Shell & security settings."))
        }
    }

    // MARK: - Shell sandbox (per project)

    @ViewBuilder
    func shellSandboxSection(_ s: AppSettings) -> some View {
        let sandbox = SandboxModePresentation.make(
            stored: s.shellOsSandboxMode, runtimeFloor: runtimeManager.activeSandboxFloor
        )
        let sandboxOff = sandbox.shown == "off"
        settingsSection(
            String(localized: "Shell commands"),
            subtitle: String(localized: "What commands the agent runs in this project may do on their own.")
        ) {
            SettingsToggleRow(
                title: String(localized: "Run every command without asking"),
                detail: String(localized: "Convenient for trusted projects, but the agent can then run anything — including deleting files. Leave off to approve commands, or allow safe ones in Settings › Shell & security."),
                isOn: binding(\.shellAutoApprove)
            )

            settingsPickerRow(
                String(localized: "Sandbox"),
                detail: String(localized: "A macOS boundary around each command: it can only change files in this project, temporary folders and package caches. “Always” refuses to run a command when the sandbox cannot start."),
                selection: sandboxSelection(sandbox),
                options: [
                    SettingsSegmentOption(value: "prefer", label: String(localized: "When available")),
                    SettingsSegmentOption(value: "require", label: String(localized: "Always")),
                    SettingsSegmentOption(value: "off", label: String(localized: "Off"))
                ]
            )
            .disabled(sandbox.isLocked)
            .opacity(sandbox.isLocked ? 0.55 : 1)
            if let reason = sandbox.lockReason {
                settingsNote(reason)
            }

            SettingsToggleRow(
                title: String(localized: "Allow internet access"),
                detail: String(localized: "Off keeps the sandbox offline outside the built-in registry list — private npm registries, fonts, CDNs and brew need this (or a per-command approve). npm, pip and cargo installs already work; risky commands still ask. Services on this computer (localhost) stay reachable, including databases and HTTP proxies — except SOCKS/Tor proxies, the Docker TCP port (unless Docker access is on) and the ports of this app and your configured model servers."),
                isOn: binding(\.shellSandboxFullNetwork),
                isEnabled: !sandboxOff
            )

            SettingsToggleRow(
                title: String(localized: "Allow local servers"),
                detail: String(localized: "Lets sandboxed commands run a dev server the agent can open in the browser pane. A server that listens on all interfaces is reachable from your network, like one you start yourself."),
                isOn: binding(\.shellSandboxLocalServers),
                isEnabled: !sandboxOff
            )

            SettingsToggleRow(
                title: String(localized: "Allow Docker access"),
                detail: String(localized: "Lets sandboxed commands reach the Docker daemon and read the registry auth config. The socket is daemon-level power — off keeps docker commands asking to leave the sandbox."),
                isOn: binding(\.shellSandboxDockerAccess),
                isEnabled: !sandboxOff
            )

            settingsPickerRow(String(localized: "Project files"), selection: binding(\.shellSandboxFilesystem), options: [
                SettingsSegmentOption(value: "workspace-write", label: String(localized: "Can be changed")),
                SettingsSegmentOption(value: "read-only", label: String(localized: "Read-only"))
            ])
            .disabled(sandboxOff)
            .opacity(sandboxOff ? 0.55 : 1)
        }
    }

    /// A locked picker shows the enforced mode and never writes over the stored one.
    private func sandboxSelection(_ sandbox: SandboxModePresentation) -> Binding<String> {
        let stored = binding(\.shellOsSandboxMode)
        return Binding(
            get: { sandbox.shown },
            set: { if !sandbox.isLocked { stored.wrappedValue = $0 } }
        )
    }

    // MARK: - Supply chain (per project)

    @ViewBuilder
    func supplyChainSection(_ s: AppSettings) -> some View {
        settingsSection(
            String(localized: "Dependencies"),
            subtitle: String(localized: "Guardrails for packages the agent installs in this project.")
        ) {
            SettingsToggleRow(
                title: String(localized: "Block npm install scripts"),
                detail: String(localized: "Packages can run their own code while they install. With this on, installs use --ignore-scripts so nothing runs by surprise."),
                isOn: binding(\.npmIgnoreScripts)
            )
        }
    }

    func addCommand() {
        Task { await viewModel.addAllowedCommand(apiService: apiService) }
    }

    func removeAllowedCommand(_ command: String) async {
        await viewModel.removeAllowedCommand(command, apiService: apiService)
    }

    // MARK: - Project Hooks

    var projectHooksSection: some View {
        settingsSection(
            String(localized: "Project hooks"),
            subtitle: String(localized: "Commands that run automatically at points in the agent's work (for example before a commit). Stored in this project's .mokun/hooks.json.")
        ) {
            HStack(spacing: 8) {
                Label(hooksPath.isEmpty ? ".mokun/hooks.json" : hooksPath, systemImage: "doc.text")
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer(minLength: 16)
                Button {
                    Task { await reloadHooks() }
                } label: {
                    Label(MokunAction.pageReload.label, systemImage: MokunAction.pageReload.symbol)
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(hooksLoading || viewModel.importedHooksApproving)
                Button {
                    Task { await saveHooks() }
                } label: {
                    Label(hooksSaving ? String(localized: "Saving") : String(localized: "Save"), systemImage: "square.and.arrow.down")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(hooksSaving || viewModel.importedHooksApproving || hooksJson.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }

            TextEditor(text: syncField(\.hooksJson))
                .font(MokunType.mono(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
                .scrollContentBackground(.hidden)
                .padding(6)
                .settingsFieldBackground(RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
                .frame(minHeight: 220)
                .settingsCardRole(.note)

            HStack(spacing: 8) {
                Button {
                    viewModel.insertHookTemplate()
                } label: {
                    Label("Insert template", systemImage: "plus.rectangle.on.rectangle")
                }
                .buttonStyle(MokunSecondaryButtonStyle())

                Button {
                    viewModel.revealHooksFile()
                } label: {
                    Label("Reveal", systemImage: "folder")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(hooksPath.isEmpty)

                Spacer()

                if hooksLoading {
                    MokunSpinner(tint: MokunTheme.accent)
                } else if let hooksMessage {
                    Text(hooksMessage)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(viewModel.hooksMessageIsError ? MokunTheme.danger : MokunTheme.inkMuted)
                        .lineLimit(2)
                }
            }
            .settingsCardRole(.note)
            settingsNote(String(localized: "Supported events: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop. Tool events support matcher values like shell_exec, workspace_write, or shell_exec|shell_start. Exit code 2 blocks; stdout JSON can return decision/block or additionalContext. Hooks run shell commands with your full environment, so a hooks file from a cloned repo or an agent edit stays off until you save it here."))

            if let imported = viewModel.importedHooks {
                ImportedClaudeHooksBlock(
                    imported: imported,
                    isApproving: viewModel.importedHooksApproving,
                    message: viewModel.importedHooksMessage,
                    messageIsError: viewModel.importedHooksMessageIsError,
                    canApprove: !hooksLoading && !hooksSaving,
                    onApprove: { Task { await viewModel.approveImportedHooks(apiService: apiService) } }
                )
            }
        }
    }

    func reloadHooks() async {
        await viewModel.reloadHooks(apiService: apiService)
    }

    // MARK: - Approved skill hooks

    var skillHookApprovalsSection: some View {
        SkillHookApprovalsSection(
            approvals: viewModel.skillHookApprovals,
            isLoading: viewModel.skillHookApprovalsLoading,
            errorMessage: viewModel.skillHookApprovalsError,
            revokingId: viewModel.skillHookRevokingId,
            onRefresh: { Task { await viewModel.reloadSkillHookApprovals(client: apiService) } },
            onRevoke: { approval in
                Task { await viewModel.revokeSkillHookApproval(approval, client: apiService) }
            }
        )
        // Loaded when the Shell pane shows (and again on reconnect), not with every Settings open.
        .task(id: apiService.isConnected) {
            await viewModel.reloadSkillHookApprovals(client: apiService)
        }
    }

    func saveHooks() async {
        await viewModel.saveHooks(apiService: apiService)
    }
}

/// Project Hooks → hooks imported read-only from Claude Code settings files.
/// Layout only — `SettingsViewModel+RemainingPanes` owns the approve flight.
private struct ImportedClaudeHooksBlock: View {
    let imported: ImportedProjectHooks
    let isApproving: Bool
    let message: String?
    let messageIsError: Bool
    let canApprove: Bool
    let onApprove: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text("Imported from Claude Code")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                Spacer()
                trustLabel
            }

            VStack(alignment: .leading, spacing: 2) {
                ForEach(imported.sources, id: \.self) { source in
                    Label(source, systemImage: "doc.text")
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .help(source)
                }
            }

            ScrollView {
                Text(imported.json)
                    .font(MokunType.mono(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10)
            }
            .frame(minHeight: 120, maxHeight: 220)
            .settingsFieldBackground(RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
            .accessibilityLabel("Imported hooks JSON (read-only)")

            HStack(spacing: 8) {
                if imported.needsApproval {
                    Button(action: onApprove) {
                        Label(isApproving ? String(localized: "Approving") : String(localized: "Approve imported hooks"), systemImage: "checkmark.shield")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(isApproving || !canApprove)
                    .help("Allow exactly these commands to run in this project")
                }
                Spacer()
                if isApproving {
                    MokunSpinner(tint: MokunTheme.accent)
                } else if let message {
                    Text(message)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(messageIsError ? MokunTheme.danger : MokunTheme.inkMuted)
                        .lineLimit(3)
                } else if let note = imported.trustNote {
                    Text(note)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(3)
                }
            }

            settingsNote(String(localized: "Read from Claude Code settings and translated to Mokun tool names. Edit them in those files; Mokun never writes them. Any change turns them off until you approve again."))
        }
    }

    @ViewBuilder
    private var trustLabel: some View {
        if imported.isTrusted {
            Label("Approved", systemImage: "checkmark.seal.fill")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.success)
        } else if let note = imported.trustNote {
            Label(imported.trust?.state == "changed" ? String(localized: "Changed") : String(localized: "Not approved"), systemImage: "exclamationmark.shield")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.warning)
                .help(note)
        } else {
            MokunEmptyState(compact: "Nothing to approve")
        }
    }
}

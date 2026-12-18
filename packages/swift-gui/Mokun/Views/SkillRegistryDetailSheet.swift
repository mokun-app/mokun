// SkillRegistryDetailSheet.swift
// Registry skill detail + security review + install, one sheet (no nested
// sheets on macOS) on the shared `SettingsSheetScaffold`.

import SwiftUI

struct RegistrySkillDetailSheet: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    let skill: RegistrySkillSummary
    @Binding var installScope: SkillsView.SkillInstallScope
    let onClose: () -> Void
    let onInstalled: (String?) -> Void

    private enum Step {
        case detail
        case security
    }

    @State private var step: Step = .detail
    @State private var skillDetail: RegistrySkillDetail?
    @State private var isLoadingDetail = false
    @State private var acknowledgedRisks = false
    @State private var isInstalling = false
    @State private var installError: String?

    var body: some View {
        SettingsSheetScaffold(
            systemImage: step == .detail ? MokunSymbol.skill : "exclamationmark.shield",
            tint: step == .detail ? MokunTheme.accent : MokunTheme.warning,
            title: skill.displayName,
            subtitle: skill.namespace
        ) {
            MokunToolbarButton(systemImage: "xmark", help: "Close", action: onClose)
                .keyboardShortcut(.cancelAction)
        } content: {
            switch step {
            case .detail:
                detailContent
            case .security:
                securityContent
            }
        } footer: {
            footer
        }
        .task {
            await loadDetail()
        }
    }

    private var detailContent: some View {
        Group {
            if let description = skillDetail?.description {
                Text(description)
                    .font(MokunType.chrome(MokunType.sectionTitle))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            RegistryInstallCount(installs: skill.installs)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)

            if let audits = skillDetail?.audits, !audits.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Security audits")
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    ForEach(Array(audits.enumerated()), id: \.offset) { _, audit in
                        RegistryAuditRow(audit: audit)
                    }
                }
            }

            if isLoadingDetail {
                HStack(spacing: 8) {
                    MokunSpinner(tint: MokunTheme.accent)
                    Text("Loading details…")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }

            if skill.gitUrl == nil {
                Label(
                    "This skill has no public source repository and cannot be installed automatically.",
                    systemImage: "exclamationmark.triangle.fill"
                )
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.warning)
            }

            if let installError, step == .detail {
                Label(installError, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
    }

    private var securityContent: some View {
        Group {
            Text("Review before you enable")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)

            Text("Skills can instruct the agent to run shell commands, read files, and call external tools. Only install skills from authors you trust.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            MokunNoticeCard(tone: .warning, title: String(localized: "Always read SKILL.md and any scripts/ before enabling."), systemImage: "exclamationmark.shield") {
                Text("Mokun scans for obvious red flags, but cannot guarantee safety. An installed skill is available to the model at once.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Toggle(isOn: $acknowledgedRisks) {
                Text("I understand and will review the skill contents")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
            }
            .toggleStyle(.mokunRow)

            if let installError {
                Label(installError, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
    }

    @ViewBuilder
    private var footer: some View {
        Group {
            if step == .detail {
                if !apiService.projectScopeIsApp {
                    Text("Install to")
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    SettingsMenuButton(
                        label: String(localized: "Install to"),
                        selection: $installScope,
                        options: SkillsView.SkillInstallScope.allCases.map {
                            SettingsSegmentOption(value: $0, label: $0.shortLabel)
                        },
                        icon: { _ in "folder" }
                    )
                }

                Spacer()

                if let webUrl = URL(string: skill.webUrl) {
                    Link(destination: webUrl) {
                        Label("Open on skills.sh", systemImage: "arrow.up.right.square")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                }

                Button {
                    installError = nil
                    acknowledgedRisks = false
                    step = .security
                } label: {
                    Label("Install", systemImage: "arrow.down.circle.fill")
                }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(isInstalling || skill.gitUrl == nil)
                .keyboardShortcut(.defaultAction)
            } else {
                Button("Back") {
                    installError = nil
                    acknowledgedRisks = false
                    step = .detail
                }
                .buttonStyle(MokunSecondaryButtonStyle())

                Spacer()

                Button(isInstalling ? String(localized: "Installing…") : String(localized: "Install skill")) {
                    Task { await installSkill() }
                }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(!acknowledgedRisks || isInstalling)
                .keyboardShortcut(.defaultAction)
            }
        }
    }

    private func loadDetail() async {
        isLoadingDetail = true
        skillDetail = nil
        defer { isLoadingDetail = false }
        skillDetail = try? await apiService.getRegistrySkill(namespace: skill.namespace, slug: skill.slug)
    }

    private func installSkill() async {
        isInstalling = true
        installError = nil
        do {
            let result = try await apiService.installFromRegistry(
                namespace: skill.namespace,
                slug: skill.slug,
                scope: installScope.rawValue,
                acknowledgedRisks: true
            )
            await MainActor.run {
                isInstalling = false
                if result.success {
                    if result.review?.hasDangerousPatterns == true {
                        appState.showToast(
                            String(localized: "Installed with security warnings — review scripts before enabling."),
                            isError: true
                        )
                    } else {
                        appState.showToast(
                            String(localized: "Installed \(result.skillName ?? skill.displayName). Review contents, then enable."),
                            isError: false
                        )
                    }
                    if let notice = result.installNotice { appState.showToast(notice, isError: true) }
                    onInstalled(result.skillId)
                } else {
                    installError = result.error ?? String(localized: "Installation failed.")
                }
            }
        } catch {
            await MainActor.run {
                isInstalling = false
                installError = error.localizedDescription
            }
        }
    }
}

/// One scanner's verdict: its name, the verdict in its tone, and the scanner's own summary.
private struct RegistryAuditRow: View {
    let audit: RegistrySkillAudit

    private var tone: (symbol: String, tint: Color, label: String) {
        switch audit.status {
        case "fail":
            ("xmark.octagon.fill", MokunTheme.danger, String(localized: "Failed", comment: "Verdict of a security audit"))
        case "warn":
            ("exclamationmark.triangle.fill", MokunTheme.warning, String(localized: "Warning", comment: "Verdict of a security audit"))
        default:
            ("checkmark.circle.fill", MokunTheme.success, String(localized: "Passed", comment: "Verdict of a security audit"))
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                MokunSymbolImage(name: tone.symbol, pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(tone.tint)
                Text(audit.provider)
                    .foregroundStyle(MokunTheme.ink)
                Text(tone.label)
                    .foregroundStyle(tone.tint)
            }
            .font(MokunType.chrome(MokunType.body, weight: .medium))
            if !audit.summary.isEmpty {
                Text(audit.summary)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

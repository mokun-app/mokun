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
            subtitle: skill.qualifiedName
        ) {
            HStack(spacing: 8) {
                if skill.verified {
                    Label("Verified", systemImage: "checkmark.seal.fill")
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                }
                MokunToolbarButton(systemImage: "xmark", help: "Close", action: onClose)
                    .keyboardShortcut(.cancelAction)
            }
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
            Text(skill.description)
                .font(MokunType.chrome(MokunType.sectionTitle))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            registryMetaRow

            if let detail = skillDetail, !detail.servers.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Suggested connectors")
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    Text(detail.servers.joined(separator: ", "))
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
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
                        Label("Open on Smithery", systemImage: "arrow.up.right.square")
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

    private var registryMetaRow: some View {
        HStack(spacing: 12) {
            if let stars = skill.externalStars, stars > 0 {
                Label("\(stars)", systemImage: "star.fill")
            }
            if let activations = skill.totalActivations, activations > 0 {
                Label("\(activations)", systemImage: "bolt.fill")
            }
            if !skill.categories.isEmpty {
                Text(skill.categories.prefix(2).joined(separator: ", "))
            }
        }
        .font(MokunType.chrome(MokunType.body, weight: .medium))
        .foregroundStyle(MokunTheme.inkMuted)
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

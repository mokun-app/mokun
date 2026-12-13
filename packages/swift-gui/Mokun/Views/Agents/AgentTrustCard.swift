// Agents/AgentTrustCard.swift
// "Needs your trust": what a project or imported agent file asks for, and the one button that
// vouches for it. Layout only; AgentEditorModel+Trust decides and records.

import SwiftUI

struct AgentTrustCard: View {
    @Bindable var model: AgentEditorModel

    var body: some View {
        let request = model.trustRequest
        MokunNoticeCard(tone: .info, title: String(localized: "Needs your trust"),
            systemImage: "lock.shield") {
            VStack(alignment: .leading, spacing: 10) {
                Text(request.changedSinceTrusted
                    ? String(localized: "This file changed since you trusted it. Until you read it again, it does not run on its own.")
                    : String(localized: "This file came with the project. Until you trust it, it does not run on its own and its permissions are not applied."))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                if !request.grantsSummary.isEmpty {
                    section(String(localized: "It asks to be allowed to"), text: request.grantsSummary)
                }
                if let script = request.script {
                    VStack(alignment: .leading, spacing: 4) {
                        sectionTitle(String(localized: "It runs this command"))
                        Text(verbatim: script)
                            .font(MokunType.mono(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.ink)
                            .textSelection(.enabled)
                            .lineLimit(8)
                    }
                }
                if !request.triggers.isEmpty {
                    section(String(localized: "It starts by itself"), text: request.triggers.joined(separator: "\n"))
                }
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    if model.trustWaitsForSave {
                        Text("You changed this automation. Save first, then read what it asks for and trust the saved file.")
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                    Button("Trust this automation") { model.trustAgent() }
                        .buttonStyle(MokunPrimaryButtonStyle())
                        .disabled(model.isTrusting || model.trustWaitsForSave)
                }
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func section(_ title: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            sectionTitle(title)
            Text(verbatim: text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(MokunType.chrome(MokunType.caption, weight: .medium))
            .foregroundStyle(MokunTheme.inkMuted)
    }
}

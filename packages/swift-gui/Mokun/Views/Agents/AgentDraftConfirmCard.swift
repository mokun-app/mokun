// Agents/AgentDraftConfirmCard.swift
// After "Continue" on the describe card: what the runtime drafted (title, handle, when, what, what
// it may do, warnings) with Edit and Create. Layout only; AgentDraftConfirm holds the words.

import SwiftUI

struct AgentDraftConfirmCard: View {
    let confirm: AgentDraftConfirm
    let onEdit: () -> Void
    let onCreate: () -> Void
    /// Saves the agent and starts a dry run.
    let onCreateAndSimulate: () -> Void
    let onCancel: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(confirm.title)
                    .mokunText(.panelTitle)
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
                    .accessibilityAddTraits(.isHeader)
                Text(verbatim: "@\(confirm.handle)")
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            fact(String(localized: "When"), systemImage: "clock") {
                ForEach(confirm.when, id: \.self) { line in
                    Text(line)
                }
            }
            fact(String(localized: "What"), systemImage: "text.alignleft") {
                Text(confirm.what)
                    .lineLimit(5)
            }
            if !confirm.allowed.isEmpty {
                fact(String(localized: "Allowed when unattended"), systemImage: "lock.open") {
                    Text(confirm.allowed)
                }
            }
            if !confirm.warnings.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(confirm.warnings, id: \.self) { warning in
                        Label {
                            Text(warning)
                                .font(MokunType.chrome(MokunType.caption))
                        } icon: {
                            MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.tiny, weight: .semibold)
                                .accessibilityHidden(true)
                        }
                        .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
            }
            HStack(spacing: 8) {
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                Spacer(minLength: 0)
                Button("Edit", action: onEdit)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                Button("Create", action: onCreate)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                    .disabled(!confirm.canCreate)
                Button("Create and dry run", action: onCreateAndSimulate)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .disabled(!confirm.canCreate)
                    .help("Saves the automation and runs it once as a dry run, so you see what it would do.")
            }
        }
        .agentInspectorCard()
    }

    private func fact<Content: View>(_ title: String, systemImage: String, @ViewBuilder content: () -> Content) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Label {
                Text(title)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
            } icon: {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(MokunTheme.inkSecondary)
            .frame(width: 96, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                content()
            }
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The describe card while the runtime drafts: the text stays, the button waits.
struct AgentDraftingNote: View {
    var body: some View {
        HStack(spacing: 8) {
            MokunSpinner()
            Text("Drafting your automation…")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
    }
}

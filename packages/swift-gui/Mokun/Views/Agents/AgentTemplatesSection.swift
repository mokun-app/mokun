// Agents/AgentTemplatesSection.swift
// The runtime's template catalog on the Agents page: category chips, then one
// row per template with its connector hint and "Use template". Layout only;
// AgentsViewModel owns the catalog and AgentTemplateCatalog the decisions.

import SwiftUI

struct AgentTemplatesSection: View {
    @Bindable var viewModel: AgentsViewModel
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        if !viewModel.templateCards.isEmpty {
            settingsSection(String(localized: "Start from a template")) {
                FlowLayout(spacing: 8, fillsWidth: false) {
                    categoryChip(title: String(localized: "All"), isOn: viewModel.templateCategory == nil) {
                        viewModel.templateCategory = nil
                    }
                    ForEach(viewModel.templateCategories, id: \.self) { category in
                        categoryChip(title: category.title, isOn: viewModel.templateCategory == category) {
                            viewModel.templateCategory = category
                        }
                    }
                }
                ForEach(viewModel.visibleTemplates) { card in
                    AgentTemplateRow(
                        card: card,
                        onUse: { viewModel.begin(templateId: card.id, folder: card.choosesFolder ? chooseFolder() : nil) },
                        onConnect: { appState.presentAppPage(.connectors) }
                    )
                }
            }
        }
    }

    /// The folder the template should work on; nil when the person cancels (the template's own folder stays).
    private func chooseFolder() -> String? {
        guard let url = MokunFolderPicker.choose(message: String(localized: "Choose the folder this automation watches.")) else { return nil }
        return (url.path as NSString).abbreviatingWithTildeInPath
    }

    private func categoryChip(title: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        return Button(action: action) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(isOn ? MokunTheme.accent : MokunTheme.inkSecondary)
                .lineLimit(1)
                .padding(.horizontal, 10)
                .frame(height: MokunControlSize.compactIcon)
                .background(shape.fill(isOn ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
                .overlay(shape.stroke(isOn ? MokunTheme.accentFill.opacity(MokunOpacity.faint) : MokunTheme.borderSoft, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

struct AgentTemplateRow: View {
    let card: AgentTemplateCard
    let onUse: () -> Void
    let onConnect: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            MokunIconTile(
                systemImage: card.category?.systemImage ?? "bolt",
                size: MokunControlSize.compactIcon,
                tint: MokunTheme.inkSecondary
            )
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(card.title)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                Text(card.description)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                if let caption = card.caption {
                    Text(caption)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
                if let hint = card.connectorHint {
                    Button(action: onConnect) {
                        Text("\(hint) — Connect")
                            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent)
                    }
                    .buttonStyle(.plain)
                    .help(String(localized: "Open the connector catalog"))
                }
            }
            Spacer(minLength: 8)
            Button("Use template", action: onUse)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .frame(minHeight: MokunControlSize.row, alignment: .top)
        .accessibilityElement(children: .contain)
    }
}

// Views/Import/ImportChooserView.swift
// The first screen of the import: two ways in (a pasted list of memories, or an export file dropped or
// chosen) and where to get an export. Onboarding's "bring" step and the Settings sheet both show it.

import SwiftUI

struct ImportChooserView: View {
    let model: ImportFlowModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var isDropTargeted = false

    var body: some View {
        VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
            OnboardingStepHeader(
                title: String(localized: "Bring what other assistants know"),
                subtitle: String(localized: "Start where you left off with ChatGPT, Claude or Gemini.")
            )
            ImportFailureNotice(text: model.failure)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) { cards }
                    .fixedSize(horizontal: false, vertical: true)
                VStack(spacing: 16) { cards }
            }
            exportGuides
        }
    }

    @ViewBuilder
    private var cards: some View {
        ImportChoiceCard(
            icon: "text.bubble",
            title: String(localized: "Memories"),
            meta: String(localized: "About 2 minutes"),
            text: String(localized: "Copy one prompt into your old assistant and paste its answer back. Mokun turns it into memories and a profile you can edit.")
        ) {
            ImportSourceLogos(providers: ["chatgpt", "anthropic"], others: String(localized: "Gemini · Copilot · any other"))
        } bottom: {
            VStack(spacing: 10) {
                HStack(spacing: 8) {
                    ImportNumberBadge(number: 1)
                    Text("Copy a prompt")
                    MokunSymbolImage(name: "arrow.right", pointSize: MokunIconSize.caption, weight: .medium)
                        .foregroundStyle(MokunTheme.inkMuted)
                    ImportNumberBadge(number: 2)
                    Text("Paste the answer")
                    Spacer(minLength: 0)
                }
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .padding(.horizontal, 14)
                .frame(height: MokunControlSize.primaryButton)
                .background(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).fill(MokunTheme.panelMuted))
                .accessibilityElement(children: .combine)
                Button("Start with memories") { model.show(.paste) }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .large, fillsWidth: true))
            }
        }
        ImportChoiceCard(
            icon: "archivebox",
            title: String(localized: "Chats & projects"),
            meta: String(localized: "From an export file"),
            text: String(localized: "Projects become Mokun projects, and your chats become searchable history.")
        ) {
            ImportSourceLogos(providers: ["chatgpt", "anthropic", "lmstudio"], others: String(localized: "Open WebUI · LibreChat"))
        } bottom: {
            dropZone
        }
    }

    // MARK: - Drop zone

    private var dropZone: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        return VStack(spacing: 8) {
            HStack(spacing: 6) {
                MokunSymbolImage(name: "arrow.down.to.line", pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.accent)
                Text("Drop the .zip or folder here")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            Button(action: chooseExport) {
                ImportBusyLabel(title: String(localized: "Choose a file…"), isBusy: model.isWorking)
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .disabled(model.isWorking)
        }
        .frame(maxWidth: .infinity)
        .frame(height: 88)
        .background(shape.fill(isDropTargeted ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
        .overlay(
            shape.strokeBorder(
                isDropTargeted ? MokunTheme.accent : MokunTheme.border,
                style: StrokeStyle(lineWidth: 1.5, dash: isDropTargeted ? [] : [5, 4])
            )
        )
        .dropDestination(for: URL.self) { urls, _ in
            let accepted = ImportFilePicker.accepted(urls)
            guard !accepted.isEmpty, !model.isWorking else { return false }
            Task { await model.readArchive(adding: accepted, apiService: apiService) }
            return true
        } isTargeted: { isDropTargeted = $0 }
        .animation(MokunMotion.quick, value: isDropTargeted)
    }

    private func chooseExport() {
        let picked = ImportFilePicker.choose()
        guard !picked.isEmpty else { return }
        Task { await model.readArchive(adding: picked, apiService: apiService) }
    }

    // MARK: - Where to get an export

    private var exportGuides: some View {
        HStack(spacing: 8) {
            Text("How to get an export:")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.trailing, 4)
            ForEach(Self.guides, id: \.name) { guide in
                if let url = guide.url {
                    Link(destination: url) {
                        guideChip(guide, opensSite: true)
                    }
                    .help(guide.detail)
                } else {
                    guideChip(guide, opensSite: false).help(guide.detail)
                }
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .contain)
    }

    private func guideChip(_ guide: ExportGuide, opensSite: Bool) -> some View {
        MokunChip {
            HStack(spacing: 4) {
                if let providerId = guide.providerId {
                    ProviderIconView(icon: ProviderIcon.resolve(providerId: providerId), size: MokunIconSize.caption, isActive: false, monoTint: MokunTheme.inkSecondary)
                }
                Text(verbatim: guide.name)
                if opensSite {
                    MokunSymbolImage(name: "arrow.up.right", pointSize: MokunIconSize.chevron, weight: .semibold)
                }
            }
        }
        .accessibilityLabel(Text(verbatim: opensSite ? "\(guide.name): \(String(localized: "How to export"))" : guide.name))
    }

    private struct ExportGuide {
        let name: String
        let detail: String
        var providerId: String? = nil
        var url: URL? = nil
    }

    /// The tooltip says what the source lets you take along; a guide link opens the source's own export page.
    private static var guides: [ExportGuide] {
        [
            ExportGuide(name: "ChatGPT", detail: String(localized: "Memories by prompt · chats as export (by email, up to 7 days)"), providerId: "chatgpt", url: ImportApp.chatgpt.exportGuide),
            ExportGuide(name: "Claude", detail: String(localized: "Chats, projects and memories as export (valid 24 h). If Claude gives you a file with links, open each one and choose the ZIP files here."), providerId: "anthropic", url: ImportApp.claude.exportGuide),
            ExportGuide(name: "Gemini", detail: String(localized: "Memories by prompt · chats via Google Takeout")),
            ExportGuide(name: "Open WebUI", detail: String(localized: "Chats: Settings › Data Controls › Export")),
            ExportGuide(name: "LibreChat", detail: String(localized: "Chats: conversations JSON export")),
            ExportGuide(name: "LM Studio", detail: String(localized: "Chats: read straight from its folder"))
        ]
    }
}

/// One way into the import: icon tile, title with its meta line, a short text, the sources it takes,
/// and a block pinned to the bottom so the two cards line up.
private struct ImportChoiceCard<Logos: View, Bottom: View>: View {
    let icon: String
    let title: String
    let meta: String
    let text: String
    @ViewBuilder let logos: () -> Logos
    @ViewBuilder let bottom: () -> Bottom

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                OnboardingLogoTile(isHighlighted: true, size: 42) {
                    MokunSymbolImage(name: icon, pointSize: MokunIconSize.large, weight: .regular)
                        .foregroundStyle(MokunTheme.accent)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Text(title)
                        .font(MokunType.chrome(MokunType.heading, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text(meta)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            Text(text).modifier(ImportCardText())
            logos()
            Spacer(minLength: 4)
            bottom()
        }
        .padding(20)
        .frame(minWidth: 280, idealWidth: 320, maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .onboardingPanel()
    }
}

/// The marks of the assistants a card takes from, then the others by name.
private struct ImportSourceLogos: View {
    let providers: [String]
    let others: String

    var body: some View {
        HStack(spacing: 8) {
            ForEach(providers, id: \.self) { providerId in
                ProviderIconView(icon: ProviderIcon.resolve(providerId: providerId), size: MokunIconSize.control, isActive: false, monoTint: MokunTheme.inkSecondary)
            }
            Text(others)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .accessibilityElement(children: .combine)
    }
}

/// The small numbered circle of a two-step strip.
private struct ImportNumberBadge: View {
    let number: Int

    var body: some View {
        Text(verbatim: "\(number)")
            .font(MokunType.chrome(MokunType.badge, weight: .semibold))
            .foregroundStyle(MokunTheme.accent)
            .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
            .background(Circle().fill(MokunTheme.panelBackground))
            .accessibilityHidden(true)
    }
}

/// Body copy of a card.
struct ImportCardText: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
    }
}

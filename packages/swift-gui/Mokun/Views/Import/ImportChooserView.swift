// Views/Import/ImportChooserView.swift
// The first screen of the import: two ways in (a pasted list of memories, or an export file)
// and what each assistant lets you take along.

import SwiftUI

struct ImportChooserView: View {
    let model: ImportFlowModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            OnboardingStepHeader(
                title: String(localized: "Bring what other assistants know"),
                subtitle: String(localized: "Start where you left off: what ChatGPT, Claude or Gemini learned about you, and the projects you set up there. Everything is read on this Mac, and nothing is kept until you have looked at it.")
            )
            ImportFailureNotice(text: model.failure)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) { cards }
                VStack(spacing: 16) { cards }
            }
            OnboardingFootnote(
                systemImage: "lock",
                text: String(localized: "Read and sorted on this Mac. You decide what Mokun keeps, and you can import later or undo it at any time in Settings › Import data.")
            )
            takeAlongGrid
        }
    }

    @ViewBuilder
    private var cards: some View {
        ImportCard {
            cardHead(title: String(localized: "Memories"), badge: String(localized: "About 2 minutes"))
            Text("Copy one prompt into your old assistant and paste its answer back. Mokun turns it into memories and a short profile you can edit.")
                .modifier(ImportCardText())
            Text("ChatGPT · Claude · Gemini · Copilot · any other")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
            Spacer(minLength: 0)
            Button("Start with memories") { model.show(.paste) }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
        }
        // Text asks for its one-line width; an ideal width lets the two cards sit side by side.
        .frame(minWidth: 280, idealWidth: 320, maxWidth: .infinity)
        ImportCard {
            cardHead(title: String(localized: "Chats & projects"), badge: String(localized: "From an export file"))
            Text("Drop the export your old assistant emails you. Projects become Mokun projects, your chats become searchable history.")
                .modifier(ImportCardText())
            Text("ChatGPT · Claude · Open WebUI · LibreChat · LM Studio")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
            Spacer(minLength: 0)
            Button(action: chooseExport) {
                ImportBusyLabel(title: String(localized: "Choose an export"), isBusy: model.isWorking)
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .large))
            .disabled(model.isWorking)
        }
        .frame(minWidth: 280, idealWidth: 320, maxWidth: .infinity)
    }

    private func cardHead(title: String, badge: String) -> some View {
        HStack(spacing: 8) {
            Text(title)
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            MokunChip(size: .compact) { Text(badge) }
        }
    }

    private func chooseExport() {
        let picked = ImportFilePicker.choose()
        guard !picked.isEmpty else { return }
        Task { await model.readArchive(adding: picked, apiService: apiService) }
    }

    // MARK: - What each assistant lets you take along

    private var takeAlongGrid: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("What each assistant lets you take along")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 260), spacing: 16, alignment: .topLeading)], alignment: .leading, spacing: 12) {
                ForEach(Self.sources, id: \.name) { source in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: source.name)
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Text(source.detail)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                        if let guide = source.guide {
                            Link(destination: guide) {
                                Label("How to export", systemImage: "arrow.up.right")
                                    .labelStyle(.titleAndIcon)
                                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                                    .foregroundStyle(MokunTheme.accent)
                            }
                            .accessibilityLabel(Text(verbatim: "\(source.name): \(String(localized: "How to export"))"))
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .contain)
                }
            }
        }
    }

    private struct Source {
        let name: String
        let detail: String
        var guide: URL? = nil
    }

    private static var sources: [Source] {
        [
            Source(name: "ChatGPT", detail: String(localized: "Memories by prompt · chats as export (by email, up to 7 days)"), guide: ImportApp.chatgpt.exportGuide),
            Source(name: "Claude", detail: String(localized: "Chats, projects and memories as export (valid 24 h). If Claude gives you a file with links, open each one and choose the ZIP files here."), guide: ImportApp.claude.exportGuide),
            Source(name: "Gemini", detail: String(localized: "Memories by prompt · chats via Google Takeout")),
            Source(name: "Copilot", detail: String(localized: "Memories by prompt")),
            Source(name: "Open WebUI", detail: String(localized: "Chats: Settings › Data Controls › Export")),
            Source(name: "LibreChat", detail: String(localized: "Chats: conversations JSON export")),
            Source(name: "LM Studio", detail: String(localized: "Chats: read straight from its folder")),
            Source(name: "Claude Code · Cursor", detail: String(localized: "Nothing to import: Mokun reads CLAUDE.md and Cursor rules"))
        ]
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

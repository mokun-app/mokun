// KnowledgeIndexView.swift
// The folders the document index keeps searchable, with per-folder status and
// the files it could not read. The switches sit above this view (project group › Index).

import AppKit
import SwiftUI

struct KnowledgeIndexView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var vm: KnowledgeIndexViewModel
    @State private var confirmRebuild = false
    @State private var confirmDelete = false

    /// The project home's Memory & search section scrolls itself: the view then draws its column without a scroll view of its own.
    private let embedded: Bool
    /// The general chats' page has no project documents to mention.
    private let sharedSpace: Bool

    /// `viewModel` lets previews, offscreen checks and a project home share a status.
    init(viewModel: KnowledgeIndexViewModel = KnowledgeIndexViewModel(), embedded: Bool = false, sharedSpace: Bool = false) {
        _vm = State(initialValue: viewModel)
        self.embedded = embedded
        self.sharedSpace = sharedSpace
    }

    private var progress: FolderIndexProgress? { apiService.workspace.folderIndexProgress }

    private var presentation: KnowledgeIndexPresentation? {
        vm.status.map { KnowledgeIndexPresentation(status: $0, progress: progress) }
    }

    var body: some View {
        Group {
            if embedded {
                column
            } else {
                ScrollView {
                    column
                        .padding(.horizontal, ShellModalMetrics.contentInset)
                        .padding(.top, 4)
                        .padding(.bottom, 28)
                }
            }
        }
        .task { await vm.load(apiService: apiService) }
        // The switches above save through Settings; the index opens or closes after.
        .onChange(of: apiService.cachedSettings(forProjectRoot: apiService.projectScopeRoot)?.projectKnowledgeEnabled) { _, _ in
            vm.scheduleReload(apiService: apiService)
        }
        .onChange(of: apiService.projectDataRoot) { _, _ in Task { await vm.load(apiService: apiService) } }
        .onChange(of: progress?.stage) { _, _ in vm.scheduleReload(apiService: apiService) }
        .onChange(of: progress?.searchableFiles) { _, _ in vm.scheduleReload(apiService: apiService) }
        .onDisappear { vm.cancelPendingWork() }
        .mokunAlert("Rebuild the index?", isPresented: $confirmRebuild) {
            Button("Rebuild") { vm.clearIndex(rebuild: true, apiService: apiService, appState: appState) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(KnowledgeIndexPresentation.rebuildMessage())
        }
        .mokunAlert("Delete the index?", action: .knowledgeIndexDelete, isPresented: $confirmDelete) {
            Button("Delete index", role: .destructive) { vm.clearIndex(rebuild: false, apiService: apiService, appState: appState) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(KnowledgeIndexPresentation.deleteMessage(sizeText: presentation?.storage?.sizeText ?? ""))
        }
    }

    private var column: some View {
        VStack(alignment: .leading, spacing: 8) {
            SettingsSectionHeader(title: String(localized: "Indexed folders"))
            if let presentation {
                content(presentation)
                if let storage = presentation.storage {
                    storageSection(storage)
                        .padding(.top, 12)
                }
            } else if let loadError = vm.loadError {
                settingsNote(loadError)
            } else {
                MokunSpinner()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Size on disk and how much of it is understood, with the two ways to start over.
    private func storageSection(_ storage: KnowledgeIndexPresentation.Storage) -> some View {
        settingsSection(
            String(localized: "Index storage"),
            subtitle: String(localized: "The index lives on this Mac. Rebuilding or deleting it never changes your files.")
        ) {
            SettingsRow(title: String(localized: "Index size")) {
                HStack(spacing: 8) {
                    if vm.isClearing {
                        MokunSpinner()
                    }
                    storageValue(storage.sizeText)
                }
            }
            if let embedded = storage.embeddedText {
                SettingsRow(title: String(localized: "Understood passages")) {
                    storageValue(embedded)
                }
            }
            SettingsRow(
                title: String(localized: "Rebuild document index"),
                detail: String(localized: "Read all folders again from scratch.")
            ) {
                Button("Rebuild…") { confirmRebuild = true }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(!storage.canRebuild || vm.isClearing)
            }
            SettingsRow(
                title: String(localized: "Delete document index"),
                detail: String(localized: "Free the space. Indexing stays paused until you resume it.")
            ) {
                Button(role: .destructive) { confirmDelete = true } label: {
                    Text("Delete…").foregroundStyle(MokunTheme.danger)
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(vm.isClearing)
            }
        }
    }

    private func storageValue(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.body).monospacedDigit())
            .foregroundStyle(MokunTheme.inkSecondary)
    }

    @ViewBuilder
    private func content(_ p: KnowledgeIndexPresentation) -> some View {
        if let activity = p.activity {
            activityRow(activity)
        }
        switch p.empty {
        case .searchOff:
            MokunEmptyState(
                title: "Document search is off",
                message: sharedSpace
                    ? "Turn on Search documents above to index the working folders of your chats."
                    : "Turn on Search documents above to index this project's documents and the working folders of your chats.",
                systemImage: "doc.text.magnifyingglass",
                scale: .panel
            )
            .frame(maxWidth: .infinity)
        case .nothingIndexed:
            MokunEmptyState(
                title: "Nothing indexed yet",
                message: "Mokun can search your documents and quote them in answers: PDFs, Word, Excel, slides and notes. Choose a working folder in a chat or add documents to a project. Mokun indexes them in the background, and everything stays on this Mac.",
                systemImage: "doc.text.magnifyingglass",
                scale: .panel
            )
            .frame(maxWidth: .infinity)
        case .none:
            VStack(spacing: 0) {
                ForEach(Array(p.rows.enumerated()), id: \.element.id) { index, row in
                    if index > 0 {
                        MokunDivider(strength: .hairline)
                    }
                    KnowledgeIndexSourceRow(row: row)
                }
            }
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

    private func activityRow(_ activity: KnowledgeIndexPresentation.Activity) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(activity.title)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text(activity.subtitle)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
                Spacer()
                if let eta = activity.etaText {
                    Text(eta)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Button {
                    vm.setPaused(!activity.isPaused, apiService: apiService, appState: appState)
                } label: {
                    Label(activity.isPaused ? String(localized: "Resume") : String(localized: "Pause"), systemImage: activity.isPaused ? "play.fill" : "pause.fill")
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            FolderIndexBar(fraction: activity.fraction, height: 4)
                .accessibilityLabel("Indexing progress")
                .accessibilityValue("\(Int((activity.fraction * 100).rounded(.down))) percent")
        }
    }
}

/// One indexed folder: what it is, how much of it is searchable, and the files
/// that failed (named, behind a disclosure).
private struct KnowledgeIndexSourceRow: View {
    let row: KnowledgeIndexPresentation.Row
    @State private var showErrors = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 12) {
                MokunSymbolImage(name: stateIcon, pointSize: MokunIconSize.control, weight: .semibold)
                    .foregroundStyle(stateTint)
                    .padding(.top, 2)
                    .accessibilityLabel(stateLabel)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(row.title)
                            .font(MokunTheme.chromeFont(MokunType.sectionTitle, weight: .medium))
                            .foregroundStyle(MokunTheme.ink)
                            .lineLimit(1)
                        Text(row.kindText)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    Text(row.detail)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(2)
                        .truncationMode(.middle)
                        .help(row.folderPath ?? row.detail)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(row.countsText)
                        .font(MokunType.chrome(MokunType.bodySmall).monospacedDigit())
                        .foregroundStyle(MokunTheme.inkSecondary)
                    if let indexed = row.indexedText {
                        Text(indexed)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                if let folder = row.folderPath {
                    MokunToolbarButton(systemImage: "folder", help: "Show in Finder", size: 26) {
                        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: folder)])
                    }
                }
            }
            if case .issues(let count) = row.state {
                InspectorDisclosure(
                    title: String(localized: "\(count) files could not be read"),
                    isExpanded: $showErrors
                ) {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(row.errors.enumerated()), id: \.offset) { _, error in
                            HStack(alignment: .center, spacing: 6) {
                                FolderIssueText(file: error.file, message: error.message, messageLines: 2)
                                Spacer(minLength: 4)
                                MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Open \(error.file)", size: 24) {
                                    NSWorkspace.shared.open(URL(fileURLWithPath: error.path))
                                }
                            }
                        }
                        if count > row.errors.count {
                            Text("and \(count - row.errors.count) more")
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                    .padding(.top, 6)
                }
                .padding(.leading, 28)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    private var stateIcon: String {
        switch row.state {
        case .ready: return "checkmark.circle.fill"
        case .notIndexedYet: return "circle.dashed"
        case .issues: return "exclamationmark.triangle.fill"
        }
    }

    private var stateTint: Color {
        switch row.state {
        case .ready: return MokunTheme.success
        case .notIndexedYet: return MokunTheme.inkMuted
        case .issues: return MokunTheme.warning
        }
    }

    private var stateLabel: String {
        switch row.state {
        case .ready: return String(localized: "Searchable")
        case .notIndexedYet: return String(localized: "Not indexed yet")
        case .issues(let count): return String(localized: "\(count) files could not be read")
        }
    }
}

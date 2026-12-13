// Views/Import/ImportedFromAssistantsSection.swift
// Settings › Memory & search: start an import at any time, see the batches already brought in
// and undo one. The sheet runs the same screens as onboarding.

import SwiftUI

struct ImportedFromAssistantsSection: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    @State private var batches = ImportBatchesModel()
    @State private var showsImport = false

    var body: some View {
        settingsSection(String(localized: "Imported from other assistants")) {
            SettingsRow(title: String(localized: "Import from another assistant")) {
                Button("Import from another assistant") { showsImport = true }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            }
            ForEach(batches.status?.batches ?? []) { batch in
                SettingsRow(title: Self.title(batch), detail: Self.detail(batch)) {
                    Button("Undo import") { batches.askToUndo(batch) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                }
            }
            if let learning = batches.status?.learning {
                SettingsRow(title: String(localized: "Learning from chats: \(learning.done) / \(learning.total)", comment: "Import: progress of the background pass over imported chats"))
            }
            if let failure = batches.failure {
                MokunNoticeCard(tone: .danger) { MokunNoticeText(failure) }
            }
        }
        .task { batches.refresh(apiService: apiService) }
        .onDisappear { batches.cancelPendingWork() }
        .mokunSheet(isPresented: $showsImport) {
            ImportFlowSheet(isPresented: $showsImport) { outcome in
                appState.showToast(String(localized: "Imported: \(ImportCountText.brought(outcome))"), isError: false)
                batches.refresh(apiService: apiService)
            }
        }
        .mokunAlert(
            "Undo this import?",
            action: .importUndo,
            isPresented: $batches.showUndoConfirm,
            presenting: batches.undoCandidate
        ) { batch in
            Button("Undo import", role: .destructive) { Task { await batches.undo(batch, apiService: apiService) } }
            Button("Cancel", role: .cancel) {}
        } message: { batch in
            Text(ImportBatchesModel.undoMessage(batch))
        }
    }

    private static func title(_ batch: ImportBatch) -> String {
        let name = batch.app.displayName
        guard let date = batch.createdDate else { return name }
        return "\(name) · \(date.formatted(date: .abbreviated, time: .omitted))"
    }

    private static func detail(_ batch: ImportBatch) -> String {
        ImportCountText.list(ImportCounts(
            memories: batch.counts.memories, projects: batch.counts.projects, files: 0, chats: batch.counts.chats
        ))
    }
}

/// The import screens as a sheet; closing it keeps nothing that was not committed.
struct ImportFlowSheet: View {
    @Binding var isPresented: Bool
    let onImported: (ImportOutcome) -> Void

    @State private var model = ImportFlowModel()

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Spacer()
                Button("Cancel") { isPresented = false }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                    .keyboardShortcut(.cancelAction)
            }
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 16)
            ImportFlowView(model: model)
        }
        .frame(minWidth: 760, minHeight: 620)
        .shellSheetBackground()
        .onAppear {
            model.onFinished = { outcome in
                isPresented = false
                onImported(outcome)
            }
        }
    }
}

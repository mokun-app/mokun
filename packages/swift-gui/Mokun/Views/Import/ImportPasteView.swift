// Views/Import/ImportPasteView.swift
// Memories by prompt: copy one prompt, ask the old assistant, paste its answer back.

import SwiftUI

struct ImportPasteView: View {
    @Bindable var model: ImportFlowModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var copied = false

    private var hasModel: Bool { apiService.cachedSettings?.hasSelectedProvider == true }

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            Text("Ask your old assistant what it knows")
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            ImportFailureNotice(text: model.failure)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    askColumn.frame(maxWidth: .infinity)
                    pasteColumn.frame(maxWidth: .infinity)
                }
                VStack(spacing: 16) {
                    askColumn
                    pasteColumn
                }
            }
            HStack {
                Button("Back") { model.show(.chooser) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .large))
                Spacer()
            }
        }
    }

    // MARK: - Steps 1 and 2

    private var askColumn: some View {
        ImportCard(spacing: 16) {
            ImportStepTitle(number: 1, title: String(localized: "Copy this prompt"))
            Text(verbatim: ImportFlowModel.promptText)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.ink)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).fill(MokunTheme.panelMuted))
            Button(copied ? String(localized: "Copied") : String(localized: "Copy prompt")) { copyPrompt() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            Text("Remove anything you'd rather not bring before you send it.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
            MokunDivider()
            ImportStepTitle(number: 2, title: String(localized: "Paste it into a chat there"))
            FlowLayout(spacing: 8) {
                ForEach(ImportApp.pasteSources, id: \.self) { app in
                    Button(String(localized: "Open \(app.displayName) ↗", comment: "Import: opens the assistant's website in the browser")) {
                        model.openSite(of: app)
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
            Text("Opens in your browser, where you are signed in. Use a chat where its memory is on, so it answers from what it saved.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            MokunNoticeCard(tone: .info) {
                MokunNoticeText(String(localized: "The answer is often incomplete: assistants summarize what they saved. Ask once more (\"anything else?\") and paste both answers."))
            }
        }
    }

    private func copyPrompt() {
        model.copyPrompt()
        copied = true
        Task {
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }

    // MARK: - Step 3

    private var pasteColumn: some View {
        ImportCard(spacing: 12) {
            ImportStepTitle(number: 3, title: String(localized: "Paste the answer here"))
            ProjectTextEditor(title: String(localized: "Paste the answer here"), text: $model.pasteText, height: 280)
            HStack(spacing: 12) {
                Text("\(model.pasteLineCount) lines", comment: "Import: lines in the pasted answer")
                    .font(MokunType.chrome(MokunType.caption))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkMuted)
                Spacer(minLength: 8)
                Button { Task { await model.sortPaste(apiService: apiService) } } label: {
                    ImportBusyLabel(title: String(localized: "Sort it for me"), isBusy: model.isWorking)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .disabled(!model.canSort)
            }
            if !hasModel {
                OnboardingFootnote(
                    systemImage: "info.circle",
                    text: String(localized: "Without a model, Mokun keeps the lines as written and sorts them once you add one.")
                )
            }
        }
    }
}

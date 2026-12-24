// Views/KeptWorktreesViews.swift
// A code project's home: the card that counts the copies sub-agents left behind, and the sheet that
// lists them. The card exists only while there is one.

import AppKit
import SwiftUI

struct KeptWorktreesBlock: View {
    let model: KeptWorktreesModel
    let projectRoot: String
    /// The title of the chat a copy belongs to; nil when the project lists no such chat.
    let chatTitle: (String) -> String?

    @State private var showsSheet = false

    init(model: KeptWorktreesModel, projectRoot: String, chatTitle: @escaping (String) -> String?) {
        self.model = model
        self.projectRoot = projectRoot
        self.chatTitle = chatTitle
    }

    var body: some View {
        if !model.entries.isEmpty {
            ProjectHomeGlanceBlock(title: String(localized: "Kept from sub-agents")) {
                Button("Review") { showsSheet = true }.buttonStyle(.plain).homeLinkStyle()
            } content: {
                Text("\(model.entries.count) copies of the project")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            .mokunSheet(isPresented: $showsSheet) {
                KeptWorktreesSheet(model: model, projectRoot: projectRoot, chatTitle: chatTitle) { showsSheet = false }
            }
        }
    }
}

private struct KeptWorktreesSheet: View {
    @Bindable var model: KeptWorktreesModel
    let projectRoot: String
    let chatTitle: (String) -> String?
    let onClose: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Kept from sub-agents")
                .mokunText(.heading)
                .foregroundStyle(MokunTheme.ink)
            Text("A sub-agent works in its own copy of the project. These copies stay because not everything in them reached your project.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            ScrollView {
                SettingsCard {
                    ForEach(model.entries) { row($0) }
                }
            }
            if let failure = model.failure {
                MokunNoticeCard(tone: .danger) { MokunNoticeText(failure) }
            }
            HStack {
                Spacer()
                Button("Done", action: onClose)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                    .keyboardShortcut(.cancelAction)
            }
        }
        .padding(24)
        .frame(width: 600, height: 480)
        .shellSheetBackground()
        .onChange(of: model.entries.isEmpty) { _, empty in
            if empty { onClose() }
        }
        .mokunAlert(
            "Discard this copy?",
            action: .sessionWorktreeDiscard,
            isPresented: $model.showDiscardConfirm,
            presenting: model.candidate
        ) { entry in
            Button("Discard", role: .destructive) { Task { await model.discard(entry, port: apiService) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Its folder and the changes in it are deleted. Your project stays as it is.")
        }
    }

    private func row(_ entry: KeptWorktree) -> some View {
        let title = entry.sessionId.flatMap(chatTitle)
        let date = entry.keptDate?.formatted(date: .abbreviated, time: .shortened)
        let facts = [title == nil ? nil : date, KeptWorktreeWording.size(entry), otherFolder(entry)]
            .compactMap { $0 }
            .joined(separator: " · ")
        let detail = ([facts] + KeptWorktreeWording.differences(entry)).joined(separator: "\n")
        return SettingsRow(title: title ?? date ?? KeptWorktreeWording.size(entry), detail: detail) {
            HStack(spacing: 8) {
                Button("Show in Finder") {
                    NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: entry.path)])
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                Button("Discard") { model.askToDiscard(entry) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .disabled(model.isWorking)
            }
        }
    }

    /// Named only when the copy belongs to another folder than this project's, such as a git worktree of it.
    private func otherFolder(_ entry: KeptWorktree) -> String? {
        let own = URL(fileURLWithPath: projectRoot).resolvingSymlinksInPath().path
        let theirs = URL(fileURLWithPath: entry.projectRoot).resolvingSymlinksInPath()
        return theirs.path == own ? nil : theirs.lastPathComponent
    }
}

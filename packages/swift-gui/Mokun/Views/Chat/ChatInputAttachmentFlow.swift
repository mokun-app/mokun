// Chat/ChatInputAttachmentFlow.swift
// The composer's one attachment path: paperclip, paste, text-view drop and
// chat-area drop all converge on `ingestAttachmentImport`, which calls the
// kind-agnostic `attach` action. The runtime classifies by content and keeps
// the durable copy; the client only stages raw pasted bytes (then deletes them).

import AppKit
import SwiftUI
import UniformTypeIdentifiers

extension ChatInputView {
    func ingestAttachmentImport(_ imported: AttachmentImport) {
        viewModel.attachError = ChatAttachmentSupport.errorSummary(imported.errors)
        for candidate in imported.candidates {
            registerCandidate(candidate)
        }
        guard !imported.filePromises.isEmpty else { return }
        ChatAttachmentSupport.receiveFilePromises(imported.filePromises) { file, error in
            if let error {
                viewModel.attachError = error
            } else if let file {
                ingestAttachmentImport(AttachmentImport(candidates: [
                    .file(file, label: file.lastPathComponent, ownedTemporaryFile: file)
                ]))
            }
        }
    }

    func handleFileImporterResult(_ result: Result<[URL], any Error>) {
        switch result {
        case .success(let urls):
            ingestAttachmentImport(ChatAttachmentSupport.importFileURLs(urls))
        case .failure(let error):
            viewModel.attachError = String(localized: "Could not open the selected files: \(error.localizedDescription)")
        }
    }

    private func registerCandidate(_ candidate: AttachmentCandidate) {
        let label: String
        let uploadURL: URL
        let ownedTemporaryFile: URL?
        let thumbnail: NSImage?
        var imageFileToDecode: URL?
        switch candidate {
        case .file(let url, let fileLabel, let owned):
            label = fileLabel
            uploadURL = url
            ownedTemporaryFile = owned
            thumbnail = nil
            imageFileToDecode = ChatAttachmentSupport.looksLikeImage(url) ? url : nil
        case .pastedData(let data, let ext, let preview):
            label = ChatAttachmentSupport.pastedLabel(
                fileExtension: ext,
                isImage: preview != nil,
                existingLabels: pendingAttachments.map(\.label)
            )
            do {
                uploadURL = try ChatAttachmentSupport.writePastedData(data, fileExtension: ext)
            } catch {
                viewModel.attachError = String(localized: "Could not attach “\(label)”: \(error.localizedDescription)")
                return
            }
            ownedTemporaryFile = uploadURL
            thumbnail = preview
        }

        var pending = PendingAttachment(
            sourcePath: uploadURL.path,
            thumbnail: thumbnail,
            label: label,
            kind: thumbnail != nil || imageFileToDecode != nil ? .image : .document
        )
        withAnimation(MokunMotion.standard) {
            pendingAttachments.append(pending)
        }

        if let imageFileToDecode {
            Task { @MainActor in
                let image = await Task.detached(priority: .userInitiated) {
                    LocalImageCache.image(for: imageFileToDecode)
                }.value
                if let index = pendingAttachments.firstIndex(where: { $0.id == pending.id }),
                   pendingAttachments[index].thumbnail == nil {
                    pendingAttachments[index].thumbnail = image
                }
            }
        }

        if composerStart != nil {
            if let index = pendingAttachments.firstIndex(where: { $0.id == pending.id }) {
                pendingAttachments[index].isStaged = true
                pendingAttachments[index].ownedTemporaryFile = ownedTemporaryFile
            }
            return
        }

        Task { @MainActor in
            defer {
                if let ownedTemporaryFile {
                    ChatAttachmentSupport.removeOwnedTemporaryFile(ownedTemporaryFile)
                }
            }
            let outcome: AttachActionOutcome
            do {
                outcome = try await apiService.attach(path: uploadURL.path, filename: label)
            } catch {
                let message: String
                if case APIError.serverError(let serverMessage) = error {
                    message = serverMessage
                } else {
                    message = error.localizedDescription
                }
                outcome = .rejected(code: nil, reason: message)
            }
            switch outcome {
            case .attached(let summary):
                guard let index = pendingAttachments.firstIndex(where: { $0.id == pending.id }) else {
                    // Removed (or chat switched) while uploading.
                    _ = try? await apiService.detach(id: summary.id)
                    return
                }
                pendingAttachments[index].confirm(summary)
                if pendingAttachments[index].kind == .image,
                   pendingAttachments[index].thumbnail == nil,
                   let durable = summary.originalPath {
                    let durableURL = URL(fileURLWithPath: durable)
                    let image = await Task.detached(priority: .userInitiated) {
                        LocalImageCache.image(for: durableURL)
                    }.value
                    if let current = pendingAttachments.firstIndex(where: { $0.id == pending.id }) {
                        pendingAttachments[current].thumbnail = image
                    }
                }
            case .rejected(_, let reason):
                withAnimation { pendingAttachments.removeAll { $0.id == pending.id } }
                viewModel.attachError = String(localized: "Could not attach “\(label)”: \(reason)")
            }
        }
    }

    /// Element references arrive already admitted by the runtime (browser
    /// pick, a Design element admitted on send): they become chips at once, like a finished upload.
    func adoptComposerReferences() {
        guard composerStart == nil else { return }
        let references = referenceInbox.take(for: apiService.displayedSessionId)
        guard !references.isEmpty else { return }
        withAnimation(MokunMotion.standard) { references.forEach(appendReference) }
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    func appendReference(_ summary: StoreAttachment) {
        var pending = PendingAttachment(sourcePath: summary.originalPath ?? "", thumbnail: nil, label: summary.label, kind: .document)
        pending.confirm(summary)
        pendingAttachments.append(pending)
    }

    func removeAttachment(_ attachment: PendingAttachment) {
        withAnimation(MokunMotion.standard) {
            pendingAttachments.removeAll { $0.id == attachment.id }
        }
        detachRegisteredAttachments([attachment])
        if let temporary = attachment.ownedTemporaryFile { ChatAttachmentSupport.removeOwnedTemporaryFile(temporary) }
    }

    func detachRegisteredAttachments(_ attachments: [PendingAttachment]) {
        for attachment in attachments {
            guard let ipcId = attachment.ipcId else { continue }
            Task { _ = try? await apiService.detach(id: ipcId) }
        }
    }

    /// A send's error belongs to the chat it was sent from.
    func showSendError(_ message: String, sessionId: String?) {
        composer.giveBack(to: sessionId, text: "", attachments: [], editingMessageId: nil, error: message)
    }

    /// Puts a failed send back into its chat's composer, ahead of anything typed since. Expired ids
    /// (`attachment_missing`) are not restored — the user re-attaches them.
    func restoreFailedSend(
        text: String,
        attachments: [PendingAttachment],
        editingId: String?,
        savedState: AgentState?,
        sessionId: String?,
        missingIds: [String] = [],
        message: String?
    ) {
        composer.giveBack(
            to: sessionId,
            text: text,
            attachments: ChatInputDraftBuilder.restorableAttachments(attachments, missingIds: missingIds),
            editingMessageId: editingId,
            error: message
        )
        rollbackOptimisticRow(to: savedState, sessionId: sessionId)
    }

    /// Takes the optimistic user row back — only while the chat the send
    /// belonged to is still the one on screen.
    func rollbackOptimisticRow(to savedState: AgentState?, sessionId: String?) {
        guard let savedState, apiService.displayedSessionId == sessionId else { return }
        apiService.currentState = savedState
    }
}

// MARK: - Chat-area drop

/// Lets files be dropped anywhere on the chat column, not only on the text
/// view. Reads the live drag pasteboard so it shares the composer's one
/// reader (`ChatAttachmentSupport.collectImports`) instead of a second
/// NSItemProvider path.
struct ChatAreaAttachmentDropDelegate: DropDelegate {
    @Binding var isTargeted: Bool

    private var dragPasteboard: NSPasteboard { NSPasteboard(name: .drag) }

    /// A Folder-tab row belongs to the composer's text (a reference, not a
    /// copy), so the wider chat column does not take it as an attachment.
    func validateDrop(info: DropInfo) -> Bool {
        !ComposerFileReference.isPresent(in: dragPasteboard)
            && ChatAttachmentSupport.pasteboardHasAttachableContent(dragPasteboard)
    }

    func dropEntered(info: DropInfo) {
        isTargeted = validateDrop(info: info)
    }

    func dropExited(info: DropInfo) {
        isTargeted = false
    }

    func dropUpdated(info: DropInfo) -> DropProposal? {
        validateDrop(info: info) ? DropProposal(operation: .copy) : nil
    }

    func performDrop(info: DropInfo) -> Bool {
        isTargeted = false
        let imported = ChatAttachmentSupport.collectImports(from: dragPasteboard)
        guard !imported.isEmpty else { return false }
        NotificationCenter.default.post(name: .mokunAttachDroppedContent, object: imported)
        return true
    }
}

extension View {
    /// Accepts attachment drops on this region and forwards them to the composer.
    func chatAttachmentDropTarget(isTargeted: Binding<Bool>) -> some View {
        onDrop(
            of: [.fileURL, .image, .pdf, .data],
            delegate: ChatAreaAttachmentDropDelegate(isTargeted: isTargeted)
        )
        .overlay {
            if isTargeted.wrappedValue {
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .strokeBorder(MokunTheme.accentFill.opacity(MokunOpacity.dimmed), style: StrokeStyle(lineWidth: 2, dash: [6, 4]))
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .fill(MokunTheme.accent.opacity(MokunOpacity.hoverFill))
                    )
                    .padding(8)
                    .allowsHitTesting(false)
                    .overlay {
                        Label("Drop to attach", systemImage: "paperclip")
                            .font(MokunTheme.chromeFont(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent)
                    }
            }
        }
    }
}

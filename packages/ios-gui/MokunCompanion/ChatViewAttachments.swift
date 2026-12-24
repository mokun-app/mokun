import MokunGUIKit
import ImageIO
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Composer attachment pipeline: upload (photos / camera / files) through the
/// kind-agnostic `attach` action, own-id chips, and send with explicit ids.
extension ChatView {
    /// Chips this client attached to this chat and has not sent yet.
    var ownAttachments: [AttachmentSummary] {
        isDraft ? draftAttachments.map(\.summary) : api.composerAttachments(for: session.id)
    }

    private var remainingAttachmentSlots: Int {
        max(0, CompanionAttachmentLimits.maxPerMessage - ownAttachments.count)
    }

    var isUploadingAttachment: Bool { uploadingPhoto || uploadingDoc }

    var canSubmitComposer: Bool {
        guard !isUploadingAttachment, !sendingDraft else { return false }
        let hasText = !composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return hasText || !ownAttachments.isEmpty
    }

    // MARK: - "+" sheet

    var plusSheet: some View {
        ChatPlusSheet(
            projectId: projectId,
            projectName: projectName,
            workspaceRoot: session.workspaceRoot,
            enabledServerCount: enabledMcpServers.count,
            approvalMode: runState?.approvalMode,
            onSelectApproval: selectApprovalMode
        ) { action in
            pendingPlusAction = action
            showPlus = false
        }
        .environmentObject(api)
        .environmentObject(mcp)
    }

    /// Opens what the "+" sheet asked for, now that the sheet is gone.
    func runPendingPlusAction() {
        guard let action = pendingPlusAction else { return }
        pendingPlusAction = nil
        switch action {
        case .photo: showPhotoPicker = true
        case .camera: showCamera = true
        case .file: showFileImporter = true
        case .commands: showCommands = true
        case .confirmFullAuto: confirmingFullAuto = true
        }
    }

    func handleFileImport(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard !urls.isEmpty else { return }
            uploadDocuments(urls)
        case .failure(let error):
            Haptics.warning()
            composerNotice = String(localized: "Couldn't open the file: \(error.localizedDescription)")
        }
    }

    // MARK: - Upload

    func uploadPhotoItems(_ items: [PhotosPickerItem]) {
        let (accepted, skippedNote) = capToRemainingSlots(items)
        guard !accepted.isEmpty else {
            reportAttachmentOutcome(failures: skippedNote.map { [$0] } ?? [], attached: 0)
            return
        }
        uploadingPhoto = true
        Task {
            var failures: [String] = skippedNote.map { [$0] } ?? []
            var attached = 0
            for (index, item) in accepted.enumerated() {
                let name = "photo-\(Int(Date().timeIntervalSince1970))-\(index + 1).jpg"
                guard let raw = try? await item.loadTransferable(type: Data.self),
                      let payload = await Self.encodedOffMain(raw) else {
                    failures.append(String(localized: "Couldn't read photo \(index + 1) from the library."))
                    continue
                }
                if let failure = await admit(data: payload, filename: name) {
                    failures.append(failure)
                } else {
                    attached += 1
                }
            }
            uploadingPhoto = false
            reportAttachmentOutcome(failures: failures, attached: attached)
        }
    }

    /// Camera capture (single image) via the shared JPEG path.
    func uploadImage(_ image: UIImage) {
        guard remainingAttachmentSlots > 0 else {
            reportAttachmentOutcome(failures: [attachmentCapNote(skipped: 1)], attached: 0)
            return
        }
        uploadingPhoto = true
        Task {
            var failures: [String] = []
            if let payload = await Self.encodedOffMain(image) {
                let name = "photo-\(Int(Date().timeIntervalSince1970)).jpg"
                if let failure = await admit(data: payload, filename: name) { failures.append(failure) }
            } else {
                failures.append(String(localized: "Couldn't encode the photo."))
            }
            uploadingPhoto = false
            reportAttachmentOutcome(failures: failures, attached: failures.isEmpty ? 1 : 0)
        }
    }

    /// Decode, resize and JPEG-encode away from the main actor: a 12 MP photo is hundreds of milliseconds.
    private static func encodedOffMain(_ raw: Data) async -> Data? {
        await Task.detached(priority: .userInitiated) { jpegPayload(from: raw) }.value
    }

    private static func encodedOffMain(_ image: UIImage) async -> Data? {
        let box = UncheckedImage(image: image)
        return await Task.detached(priority: .userInitiated) {
            box.image.jpegData(compressionQuality: 1.0).flatMap { jpegPayload(from: $0) }
        }.value
    }

    /// Attaches files on disk: picked in Files, shared from another app, pasted. `whenRead` runs once every
    /// file has been read, so a caller can delete copies it made for the hand-over.
    func uploadDocuments(_ urls: [URL], whenRead: (() -> Void)? = nil) {
        let (accepted, skippedNote) = capToRemainingSlots(urls)
        guard !accepted.isEmpty else {
            whenRead?()
            reportAttachmentOutcome(failures: skippedNote.map { [$0] } ?? [], attached: 0)
            return
        }
        uploadingDoc = true
        Task {
            var failures: [String] = skippedNote.map { [$0] } ?? []
            var read: [(data: Data, filename: String)] = []
            for url in accepted {
                switch await Self.readPickedFile(url) {
                case .failure(let error):
                    failures.append(error.reason)
                case .success(let data):
                    read.append(await Self.attachmentPayload(data, filename: url.lastPathComponent))
                }
            }
            whenRead?()
            var attached = 0
            for file in read {
                if let failure = await admit(data: file.data, filename: file.filename) {
                    failures.append(failure)
                } else {
                    attached += 1
                }
            }
            uploadingDoc = false
            reportAttachmentOutcome(failures: failures, attached: attached)
        }
    }

    /// Pasted pictures and files: copied out of the clipboard into a temporary folder, attached like picked
    /// files, the copies deleted once read.
    func attachPasted(_ providers: [NSItemProvider]) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("pasted-\(UUID().uuidString)")
        Task {
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var files: [URL] = []
            for provider in providers {
                guard case .file(let type) = SharedFileHandover.payload(of: provider),
                      let file = await SharedFileHandover.copyFile(from: provider, type: type, into: folder) else { continue }
                files.append(file)
            }
            uploadDocuments(files) { try? FileManager.default.removeItem(at: folder) }
        }
    }

    /// A picture leaves as it is when the model reads its format at its size; any other (HEIC, TIFF, a
    /// 12 MP screenshot) goes the photo path's way: JPEG at most 2048 px on the long edge.
    private static func attachmentPayload(_ data: Data, filename: String) async -> (data: Data, filename: String) {
        let ext = (filename as NSString).pathExtension.lowercased()
        guard let type = UTType(filenameExtension: ext), type.conforms(to: .image),
              !type.conforms(to: .svg), !type.conforms(to: .gif) else { return (data, filename) }
        if ["jpg", "jpeg", "png", "webp"].contains(ext), let edge = pixelLongEdge(data), edge <= 2048 {
            return (data, filename)
        }
        guard let jpeg = await encodedOffMain(data) else { return (data, filename) }
        return (jpeg, (filename as NSString).deletingPathExtension + ".jpg")
    }

    /// The long edge in pixels, read from the header without decoding the picture.
    private static func pixelLongEdge(_ data: Data) -> CGFloat? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = props[kCGImagePropertyPixelWidth] as? CGFloat,
              let height = props[kCGImagePropertyPixelHeight] as? CGFloat else { return nil }
        return max(width, height)
    }

    /// Size-check before reading so a huge file never lands in memory (then
    /// again as base64). Reads off the main actor.
    private static func readPickedFile(_ url: URL) async -> Result<Data, PickedFileError> {
        await Task.detached(priority: .userInitiated) { () -> Result<Data, PickedFileError> in
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let name = url.lastPathComponent
            if let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
               let reason = CompanionAttachmentLimits.oversizeReason(bytes: size, filename: name) {
                return .failure(PickedFileError(reason: reason))
            }
            guard let data = try? Data(contentsOf: url) else {
                return .failure(PickedFileError(reason: String(localized: "Couldn't read \(name).")))
            }
            if let reason = CompanionAttachmentLimits.oversizeReason(bytes: data.count, filename: name) {
                return .failure(PickedFileError(reason: reason))
            }
            return .success(data)
        }.value
    }

    /// Upload one payload; nil on success, else a user-readable reason. The slot is checked again here:
    /// a camera shot or a file may have taken it since the picker returned.
    private func admit(data: Data, filename: String) async -> String? {
        guard remainingAttachmentSlots > 0 else { return attachmentCapNote(skipped: 1) }
        if let reason = CompanionAttachmentLimits.oversizeReason(bytes: data.count, filename: filename) {
            return reason
        }
        if isDraft {
            draftAttachments.append(DraftAttachment(filename: filename, data: data))
            return nil
        }
        switch await api.attach(data: data, filename: filename, sessionId: session.id) {
        case .attached:
            return nil
        case .rejected(_, let reason):
            return "\(filename): \(reason)"
        }
    }

    private func capToRemainingSlots<T>(_ items: [T]) -> ([T], String?) {
        let slots = remainingAttachmentSlots
        guard items.count > slots else { return (items, nil) }
        return (Array(items.prefix(slots)), attachmentCapNote(skipped: items.count - slots))
    }

    private func attachmentCapNote(skipped: Int) -> String {
        String(localized: "Up to \(CompanionAttachmentLimits.maxPerMessage) attachments per message — skipped \(skipped).")
    }

    private func reportAttachmentOutcome(failures: [String], attached: Int) {
        if failures.isEmpty {
            if attached > 0 { Haptics.success() }
            return
        }
        Haptics.warning()
        composerNotice = failures.count == 1
            ? failures[0]
            : "\(failures[0]) (+\(failures.count - 1) more)"
    }

    // MARK: - Send

    /// Why attachments and edits cannot go now.
    static func needsSendNotice(folderUnavailable: Bool, host: String) -> String {
        folderUnavailable
            ? SessionSummary.folderUnavailableText(host: host)
            : String(localized: "Attachments and edits need a connection to your \(host).")
    }

    func submitComposer() {
        let text = composerText.trimmingCharacters(in: .whitespacesAndNewlines)
        let attachments = ownAttachments
        guard !text.isEmpty || !attachments.isEmpty, !isUploadingAttachment, !sendingDraft else { return }
        if let draft { return submitDraft(draft, text: text) }
        // A chat whose folder is not there never sends directly, whatever its connection still says.
        if chatFolderUnavailable || api.status != .connected {
            guard attachments.isEmpty, editingMessageId == nil else {
                Haptics.warning()
                composerNotice = Self.needsSendNotice(
                    folderUnavailable: chatFolderUnavailable, host: HostKind.current.name)
                return
            }
            return queueOffline(text)
        }
        Haptics.send()
        dismissedPlan = PlanVisibility.dismissalOnSend(
            sessionId: session.id, todos: planTodos) ?? dismissedPlan
        let clientId = UUID().uuidString
        let typed = composerText
        let editId = editingMessageId
        composerText = ""
        composerNotice = nil
        editingMessageId = nil
        api.setComposerAttachments([], for: session.id)
        let ids = attachments.map(\.id)
        let servers = enabledMcpServers
        let epoch = api.hostEpoch
        Task {
            let result: SendResult
            if let editId {
                result = await api.editUserMessage(
                    messageId: editId, text: text, attachmentIds: ids, sessionId: session.id)
            } else {
                result = await api.sendMessage(
                    text, attachmentIds: ids, chatMcpServers: servers, clientMessageId: clientId, sessionId: session.id)
            }
            let leftHost = api.hostEpoch != epoch
            if result.queues(attachmentIds: ids, editId: editId, leftHost: leftHost),
               Outbox.shared.enqueue(text: text, sessionId: session.id, surface: api.surface, id: clientId) {
                api.retryOutboxWhileConnected()
                return
            }
            // Attachment ids belong to the computer that took them.
            restoreDraftIfRejected(result, draft: typed, attachments: leftHost ? [] : attachments, editId: editId)
        }
    }

    /// The Mac is out of reach: the text waits in the outbox and goes out, in order, once it is back.
    private func queueOffline(_ text: String) {
        guard Outbox.shared.enqueue(text: text, sessionId: session.id, surface: api.surface) else {
            Haptics.warning()
            return
        }
        Haptics.send()
        composerText = ""
        composerNotice = nil
    }

    /// A rejected send puts the draft + still-valid chips back and says why.
    private func restoreDraftIfRejected(
        _ result: SendResult, draft: String, attachments: [AttachmentSummary], editId: String?
    ) {
        guard case .rejected(_, let reason, let missing) = result else { return }
        Haptics.warning()
        returnedDrafts.put(ReturnedDraft(text: draft, notice: reason, editId: editId), for: session.id)
        let missingIds = Set(missing)
        let kept = attachments.filter { !missingIds.contains($0.id) }
        let addedSince = api.composerAttachments[session.id] ?? []
        let keptIds = Set(kept.map(\.id))
        api.setComposerAttachments(kept + addedSince.filter { !keptIds.contains($0.id) }, for: session.id)
    }

    // MARK: - Chips + notice

    func attachmentChip(_ attachment: AttachmentSummary) -> some View {
        HStack(spacing: CompanionSpace.s6) {
            Image(systemName: attachment.iconName)
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .accessibilityHidden(true)
            Text(attachment.displayName)
                .companionFont(CompanionTheme.chrome(CompanionType.caption))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.middle)
                .frame(maxWidth: 160)
            if attachment.isLimited {
                Image(systemName: "exclamationmark.triangle.fill")
                    .companionFont(CompanionTheme.chrome(CompanionType.micro))
                    .foregroundStyle(CompanionTheme.danger)
                    .accessibilityLabel(attachment.limitation?.message ?? String(localized: "Limited attachment"))
            }
            Button {
                Haptics.tap()
                if isDraft {
                    draftAttachments.removeAll { $0.id == attachment.id }
                } else {
                    Task { await api.detach(id: attachment.id, sessionId: session.id) }
                }
            } label: {
                Image(systemName: "xmark.circle.fill")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
            .hitTarget()
            .accessibilityLabel("Remove \(attachment.displayName)")
        }
        .padding(.horizontal, CompanionSpace.s10)
        .padding(.vertical, CompanionSpace.s6)
        .background(CompanionTheme.chromeFill, in: Capsule())
        .overlay(Capsule().stroke(CompanionTheme.borderSoft, lineWidth: 1))
        .onTapGesture {
            // A limited chip explains itself on tap (the runtime's message).
            if let message = attachment.limitation?.message, !message.isEmpty {
                composerNotice = "\(attachment.displayName): \(message)"
            }
        }
    }

    @ViewBuilder
    var composerNoticeRow: some View {
        if let notice = composerNotice {
            HStack(alignment: .top, spacing: CompanionSpace.s6) {
                Image(systemName: "exclamationmark.circle")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.danger)
                    .accessibilityHidden(true)
                Text(notice)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Button {
                    composerNotice = nil
                } label: {
                    Image(systemName: "xmark")
                        .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                        .foregroundStyle(CompanionTheme.inkMuted)
                }
                .hitTarget()
                .accessibilityLabel("Dismiss")
            }
        }
    }
}

/// A decoded image handed to a background task that only reads it.
private struct UncheckedImage: @unchecked Sendable {
    let image: UIImage
}

struct PickedFileError: Error {
    let reason: String
}

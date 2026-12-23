import SwiftUI

/// The chat that exists only on the phone: the first send asks the Mac for a chat in the chosen project (or an
/// incognito one), sends into it, and the shell swaps the draft for the open chat.
extension ChatView {
    var isDraft: Bool { draft != nil }

    /// The draft's own flag, or the focused chat's.
    var showsIncognito: Bool { draft?.incognito ?? isIncognito }

    var incognitoPillAction: () -> Void {
        { if draft != nil { shell.setDraftIncognito(false) } else { shell.leaveChat() } }
    }

    func submitDraft(_ draft: DraftChat, text: String) {
        guard !sendingDraft else { return }
        Haptics.send()
        sendingDraft = true
        let typed = composerText
        composerText = ""
        composerNotice = nil
        let servers = enabledMcpServers
        Task {
            await sendDraft(draft, text: text, typed: typed, servers: servers)
            sendingDraft = false
        }
    }

    /// Talk mode needs a chat on the Mac: it is created without a message and talk starts in it.
    func talkInDraft(_ draft: DraftChat) {
        guard !sendingDraft else { return }
        sendingDraft = true
        composerNotice = nil
        Task {
            if let created = await createdSession(for: draft) {
                shell.adoptToTalk(created)
            } else {
                Haptics.warning()
                composerNotice = Self.draftNotCreated
            }
            sendingDraft = false
        }
    }

    private static var draftNotCreated: String { String(localized: "Could not start the chat. Check the connection and try again.") }

    private func sendDraft(_ draft: DraftChat, text: String, typed: String, servers: [String]) async {
        // Read before the first await: by then another Mac may be the active one.
        let key = returnKey
        guard let created = await createdSession(for: draft) else {
            returnDraft(typed, notice: Self.draftNotCreated, files: draftAttachments, chatId: nil, to: key)
            return
        }
        switch await uploadDraftAttachments(to: created) {
        case .failure(let failure):
            returnDraft(typed, notice: failure.reason, files: draftAttachments, chatId: created.id, to: key)
            return
        case .success(let ids):
            let result = await api.sendMessage(
                text, attachmentIds: ids, chatMcpServers: servers, sessionId: created.id)
            if case .rejected(_, let reason, let missing) = result {
                let files = DraftAttachmentUpload.clearingUploads(draftAttachments, missing: missing)
                draftAttachments = files
                returnDraft(typed, notice: reason, files: files, chatId: created.id, to: key)
                return
            }
        }
        api.setComposerAttachments([], for: created.id)
        draftAttachments = []
        shell.adopt(created)
    }

    private func createdSession(for draft: DraftChat) async -> SessionSummary? {
        if let materialized { return materialized }
        let request = ChatDraftPolicy.createRequest(for: draft)
        let created = await api.createSession(
            chatProjectId: request.chatProjectId, incognito: request.incognito,
            projectName: draft.project?.name, projectId: draft.project?.id,
            projectIcon: draft.project?.icon, projectColor: draft.project?.color
        )
        materialized = created
        return created
    }

    /// Uploads what is not on the Mac yet; the first failure stops the send and keeps every chip.
    private func uploadDraftAttachments(to created: SessionSummary) async -> Result<[String], PickedFileError> {
        for index in draftAttachments.indices where draftAttachments[index].uploadedId == nil {
            let item = draftAttachments[index]
            switch await api.attach(data: item.data, filename: item.filename, sessionId: created.id) {
            case .attached(let summary):
                if let at = draftAttachments.firstIndex(where: { $0.id == item.id }) {
                    draftAttachments[at].uploadedId = summary.id
                }
            case .rejected(_, let reason):
                return .failure(PickedFileError(reason: "\(item.filename): \(reason)"))
            }
        }
        return .success(draftAttachments.compactMap(\.uploadedId))
    }

    private func returnDraft(
        _ text: String, notice: String, files: [DraftAttachment], chatId: String?, to key: String
    ) {
        Haptics.warning()
        returnedDrafts.put(
            ReturnedDraft(text: text, notice: notice, files: files, uploadedChatId: chatId), for: key)
    }

    /// Where this composer's unsent text comes back to. A new chat left meanwhile hands it to the next new
    /// chat; an incognito one hands it to nobody else.
    var returnKey: String {
        guard let draft, !draft.incognito else { return session.id }
        return ReturnedDrafts.newChatKey(host: ChatCache.activeHost, surface: api.surface)
    }

    var waitingReturns: [ReturnedDraft?] { [returnedDrafts.entries[session.id], returnedDrafts.entries[returnKey]] }

    /// Puts what came back into this composer, ahead of anything typed since.
    func takeReturnedDrafts() {
        for key in Set([session.id, returnKey]) {
            guard let returned = returnedDrafts.take(key) else { continue }
            composerText = ComposerTextMerge.restored(rejected: returned.text, current: composerText)
            composerNotice = returned.notice
            if editingMessageId == nil { editingMessageId = returned.editId }
            let held = Set(draftAttachments.map(\.id))
            draftAttachments += returned.files(for: materialized?.id).filter { !held.contains($0.id) }
        }
    }
}

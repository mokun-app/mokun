import Foundation
import Observation

/// A first message its new chat could not send, waiting for the composer that holds that chat.
@MainActor
@Observable
final class ComposerUnsentInbox {
    static let shared = ComposerUnsentInbox()

    struct Message {
        var text: String
        var attachments: [PendingAttachment]
        /// The send got no answer: the runtime may hold the message already.
        var mayHaveArrived = false
    }

    /// Bumps whenever a message waits; a composer already on that chat takes it on change.
    private(set) var revision = 0
    @ObservationIgnored private var waiting: [String: Message] = [:]

    /// `uploaded` are the files the chat already took; those the runtime reports as gone are left out.
    func leave(
        for chat: String, text: String, uploaded: [StoreAttachment], missingIds: [String] = [],
        mayHaveArrived: Bool = false
    ) {
        let chips = uploaded.map { summary in
            var chip = PendingAttachment(
                sourcePath: summary.originalPath ?? "", thumbnail: nil, label: summary.label, kind: .document
            )
            chip.confirm(summary)
            return chip
        }
        waiting[chat] = Message(
            text: text,
            attachments: ChatInputDraftBuilder.restorableAttachments(chips, missingIds: missingIds),
            mayHaveArrived: mayHaveArrived
        )
        revision += 1
    }

    /// Handed over once.
    func take(for chat: String) -> Message? {
        waiting.removeValue(forKey: chat)
    }
}

/// What a composer holds, kept outside its view: the chat column swaps the composer for other bars
/// (imported chat, starting workspace), and every chat's drafts have to be there when it returns.
/// `sessionId` is the chat the held text, files and edit belong to; whatever arrives later (a failed
/// send, a dictation) is addressed to the chat it started in.
@MainActor
@Observable
final class ComposerDraftState {
    /// One dictation: the chat it started in and the text it adds to.
    struct Dictation {
        let chat: String?
        let base: String
    }

    /// What waits for a chat the composer does not show at the moment.
    private struct Returned {
        var text = ""
        var attachments: [PendingAttachment] = []
        var editingMessageId: String?
        var error: String?
        var dictated = ""
    }

    /// A returned message the runtime may hold already, as it came back into the field.
    private struct Unconfirmed {
        let field: String
        let typedBefore: String
        /// The message as it was sent, to know it again in the transcript.
        let sentText: String
        let sentFiles: [PendingAttachment]
        var noticeDismissed = false

        var attachmentIds: Set<String> { Set(sentFiles.compactMap(\.ipcId)) }
    }

    /// The composer whose dictation is running; the others ignore the transcript.
    static weak var dictationOwner: ComposerDraftState?

    let model = ChatInputViewModel()
    private let unsent: ComposerUnsentInbox
    var pendingAttachments: [PendingAttachment] = []
    private(set) var editingMessageId: String?
    private(set) var sessionId: String?
    private var unconfirmed: [String: Unconfirmed] = [:]
    /// Editing a sent message borrows the field; the draft from before waits here.
    @ObservationIgnored private var draftBeforeEdit = ""
    @ObservationIgnored private var returned: [String: Returned] = [:]
    @ObservationIgnored private var dictation: Dictation?
    /// The field as the running dictation last left it, and the latest words it wrote there.
    @ObservationIgnored private var dictationShown: String?
    @ObservationIgnored private var dictationHeard = ""
    /// Once the person changed the field: their text, which stays untouched, and the words already in it.
    /// Only what is said beyond those follows their text.
    @ObservationIgnored private var dictationKept: String?
    @ObservationIgnored private var dictationSkipped = ""
    /// An input method holds marked text in the field: dictation writes wait until it is done.
    @ObservationIgnored private var isComposing = false
    @ObservationIgnored private var waitingPartial: String?
    @ObservationIgnored private var waitingFinal: (transcript: String, finished: Dictation)?
    @ObservationIgnored private var dictationTurn = 0
    /// Composer views on screen that hold this state.
    @ObservationIgnored private var views = 0

    init(unsent: ComposerUnsentInbox = .shared) {
        self.unsent = unsent
    }

    /// Whether what belongs to `chat` belongs into the field as it is now.
    func holds(_ chat: String?) -> Bool {
        guard let chat = ChatInputViewModel.composerSessionKey(chat) else { return true }
        return chat == sessionId
    }

    /// Swaps in `chat`'s draft. Returns the uploads still running, for the caller to detach;
    /// nil when the composer already holds that chat.
    func show(_ chat: String?) -> [PendingAttachment]? {
        let next = ChatInputViewModel.composerSessionKey(chat)
        let previous = sessionId
        guard next != previous else { return nil }
        // Leaving the chat ends any composition; what waited for it is written first.
        setComposing(false)
        noteDictationEdit()
        // A chat that first gets its id keeps the field as it is, edit and dictation included.
        if let previous {
            // Unfinished words go to the dictation's chat when it ends, not into this draft.
            if let dictation, dictation.chat == previous {
                model.inputText = dictationKept ?? dictation.base
                dictationShown = model.inputText
                dictationHeard = dictationSkipped
            }
            endEdit()
        }
        let switched = model.switchAttachments(pendingAttachments, from: previous, to: next)
        pendingAttachments = switched.shown
        model.attachError = nil
        model.switchDraft(from: previous, to: next)
        sessionId = next
        if let next, let waiting = returned.removeValue(forKey: next) { apply(waiting) }
        takeUnsent()
        return switched.dropped
    }

    /// Takes over the unsent first message of the chat this composer holds, if one waits.
    func takeUnsent() {
        guard let sessionId, let message = unsent.take(for: sessionId) else { return }
        let typedBefore = model.inputText
        giveBack(
            to: sessionId, text: message.text, attachments: message.attachments, editingMessageId: nil, error: nil
        )
        guard message.mayHaveArrived else { return }
        unconfirmed[sessionId] = Unconfirmed(
            field: model.inputText, typedBefore: typedBefore,
            sentText: message.text, sentFiles: message.attachments
        )
    }

    // MARK: - A message that may have arrived

    private var heldUnconfirmed: Unconfirmed? { sessionId.flatMap { unconfirmed[$0] } }

    var awaitsConfirmation: Bool { heldUnconfirmed != nil }

    /// Said while the field holds the returned message unchanged.
    var showsMayHaveArrived: Bool {
        guard let entry = heldUnconfirmed, !entry.noticeDismissed, editingMessageId == nil else { return false }
        return model.inputText == entry.field && Set(pendingAttachments.compactMap(\.ipcId)) == entry.attachmentIds
    }

    func dismissMayHaveArrived() {
        guard let sessionId else { return }
        unconfirmed[sessionId]?.noticeDismissed = true
    }

    /// The person sends: what they do with the returned message is decided.
    func forgetUnconfirmed() {
        guard let sessionId else { return }
        unconfirmed[sessionId] = nil
    }

    /// Whether the transcript of the held chat holds the returned message itself: one sent meanwhile from
    /// elsewhere (the phone, talk mode) says nothing about it.
    func holdsArrival(in messages: [StoreMessage]) -> Bool {
        guard let entry = heldUnconfirmed else { return false }
        return messages.contains { Self.isMessage($0, text: entry.sentText, files: entry.sentFiles) }
    }

    /// The transcript keeps a message as it was typed, so the text tells; a message of files alone is
    /// told by its files.
    static func isMessage(_ message: StoreMessage, text: String, files: [PendingAttachment]) -> Bool {
        guard message.role == .user, message.audience != .control else { return false }
        let sent = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard message.text.trimmingCharacters(in: .whitespacesAndNewlines) == sent else { return false }
        guard sent.isEmpty else { return true }
        let documents = files.filter { $0.kind == .document }.compactMap(\.ipcId)
        let images = files.filter { $0.kind == .image }.map(\.displayPath)
        return Set((message.documentAttachments ?? []).map(\.id)) == Set(documents)
            && Set(message.attachmentPaths ?? []) == Set(images)
    }

    /// The chat shows the message: the returned draft leaves the composer. Its files went with the message,
    /// so their chips are dropped without detaching; a text changed since stays.
    func confirmArrival() {
        guard let sessionId, let entry = unconfirmed.removeValue(forKey: sessionId) else { return }
        pendingAttachments.removeAll { $0.ipcId.map(entry.attachmentIds.contains) ?? false }
        if editingMessageId != nil {
            if draftBeforeEdit == entry.field { draftBeforeEdit = entry.typedBefore }
        } else if model.inputText == entry.field {
            model.inputText = entry.typedBefore
        }
    }

    // MARK: - Editing a sent message

    func beginEdit(_ messageId: String, text: String) {
        if editingMessageId == nil { draftBeforeEdit = model.inputText }
        editingMessageId = messageId
        model.inputText = text
    }

    /// Cancel, send and a chat switch all give the earlier draft back.
    func endEdit() {
        guard editingMessageId != nil else { return }
        editingMessageId = nil
        model.inputText = draftBeforeEdit
        draftBeforeEdit = ""
    }

    // MARK: - What comes back later

    /// Puts a message that was not sent back into its chat: now when that chat is held, else when it is shown.
    func giveBack(
        to chat: String?, text: String, attachments: [PendingAttachment], editingMessageId: String?, error: String?
    ) {
        var back = Returned(text: text, attachments: attachments, editingMessageId: editingMessageId, error: error)
        guard !holds(chat), let key = ChatInputViewModel.composerSessionKey(chat) else { return apply(back) }
        if let earlier = returned[key] {
            back.text = [earlier.text, back.text].filter { !$0.isEmpty }.joined(separator: "\n")
            back.attachments = earlier.attachments + back.attachments
            back.editingMessageId = back.editingMessageId ?? earlier.editingMessageId
            back.error = back.error ?? earlier.error
            back.dictated = earlier.dictated
        }
        returned[key] = back
    }

    private func apply(_ back: Returned) {
        let kept = Set(back.attachments.map(\.id))
        pendingAttachments = back.attachments + pendingAttachments.filter { !kept.contains($0.id) }
        if let messageId = back.editingMessageId, editingMessageId == nil {
            beginEdit(messageId, text: back.text)
        } else if !back.text.isEmpty {
            // Another edit has the field: the text joins the draft that waits behind it.
            let current = editingMessageId == nil ? model.inputText : draftBeforeEdit
            let merged = ChatInputDraftBuilder.restoredComposer(
                savedText: back.text, currentText: current, savedAttachments: [], currentAttachments: []
            ).text
            if editingMessageId == nil { model.inputText = merged } else { draftBeforeEdit = merged }
        }
        if !back.dictated.isEmpty { model.inputText = Self.dictationJoined(model.inputText, back.dictated) }
        if let error = back.error { model.attachError = error }
    }

    // MARK: - Dictation

    func beginDictation() -> Dictation {
        let started = Dictation(chat: sessionId, base: model.inputText)
        waitingFinal = nil
        endDictation()
        dictation = started
        dictationTurn += 1
        Self.dictationOwner = self
        return started
    }

    /// The running dictation started in another chat than the one now held.
    var dictatesElsewhere: Bool {
        guard Self.dictationOwner === self, let chat = dictation?.chat else { return false }
        return chat != sessionId
    }

    func showDictation(_ transcript: String) {
        guard Self.dictationOwner === self, let dictation, !dictatesElsewhere else { return }
        if isComposing {
            waitingPartial = transcript
            return
        }
        noteDictationEdit()
        model.inputText = Self.dictationJoined(
            dictationKept ?? dictation.base, Self.unshownWords(of: transcript, after: dictationSkipped)
        )
        dictationShown = model.inputText
        dictationHeard = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Looks for the person's own changes while the dictation's chat holds the field.
    private func noteDictationEdit() {
        guard let dictation, dictation.chat == nil || dictation.chat == sessionId else { return }
        guard model.inputText != (dictationShown ?? dictation.base) else { return }
        dictationKept = model.inputText
        dictationShown = model.inputText
        dictationSkipped = dictationHeard
    }

    /// The field's input method began or finished marking text.
    func setComposing(_ composing: Bool) {
        isComposing = composing
        guard !composing else { return }
        if let waiting = waitingFinal {
            waitingFinal = nil
            finishDictation(waiting.transcript, of: waiting.finished)
        } else if let partial = waitingPartial {
            waitingPartial = nil
            showDictation(partial)
        }
    }

    /// Recording is over, with or without words. A final transcript still waiting for the field keeps
    /// the dictation until it is written.
    func endDictation() {
        guard waitingFinal == nil else { return }
        dictation = nil
        dictationShown = nil
        dictationHeard = ""
        dictationKept = nil
        dictationSkipped = ""
        waitingPartial = nil
    }

    func finishDictation(_ transcript: String, of finished: Dictation) {
        if isComposing, holds(finished.chat) {
            waitingFinal = (transcript, finished)
            return
        }
        noteDictationEdit()
        let kept = dictationKept
        let tail = Self.unshownWords(of: transcript, after: dictationSkipped)
        endDictation()
        guard !holds(finished.chat), let key = finished.chat else {
            model.inputText = Self.dictationJoined(kept ?? finished.base, tail)
            return
        }
        var waiting = returned[key] ?? Returned()
        waiting.dictated = Self.dictationJoined(waiting.dictated, tail)
        returned[key] = waiting
    }

    func viewAppeared() {
        views += 1
    }

    /// A dictation never runs on without a field on screen: a running one is stopped, a pending start
    /// (permission prompt, speech model) is cancelled, and one that records all the same is stopped.
    func viewDisappeared(
        isRecording: @escaping @MainActor @Sendable () -> Bool,
        stop: @escaping @MainActor @Sendable () -> Void,
        clearError: @escaping @MainActor @Sendable () -> Void,
        cancelPendingStart: @MainActor () -> Void
    ) {
        views -= 1
        guard Self.dictationOwner === self else { return }
        if isRecording() { return stopUnasked(isRecording: isRecording, stop: stop, clearError: clearError) }
        guard dictation != nil else { return }
        onNextChange(of: isRecording) {
            guard self.views <= 0, isRecording() else { return }
            self.stopUnasked(isRecording: isRecording, stop: stop, clearError: clearError)
        }
        if views <= 0 { abandonStart(cancelPendingStart) }
    }

    /// The field a still pending start was asked from is gone: the microphone is not opened for it.
    func abandonStart(_ cancel: @MainActor () -> Void) {
        guard Self.dictationOwner === self, dictation != nil else { return }
        cancel()
        endDictation()
    }

    /// A stop the person did not ask for: hearing nothing until then is not worth a message.
    func stopUnasked(
        isRecording: @escaping @MainActor @Sendable () -> Bool,
        stop: @MainActor () -> Void,
        clearError: @escaping @MainActor @Sendable () -> Void
    ) {
        onNextChange(of: isRecording) { clearError() }
        stop()
    }

    /// Runs `then` once recording has started or ended, unless another dictation began meanwhile.
    private func onNextChange(
        of isRecording: @MainActor () -> Bool, then: @escaping @MainActor @Sendable () -> Void
    ) {
        let turn = dictationTurn
        withObservationTracking {
            _ = isRecording()
        } onChange: {
            // The change is announced before it lands: look again on the next turn of the main actor.
            Task { @MainActor in
                guard self.dictationTurn == turn, Self.dictationOwner === self else { return }
                then()
            }
        }
    }

    static func dictationJoined(_ base: String, _ transcript: String) -> String {
        let spoken = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !spoken.isEmpty else { return base }
        return base.isEmpty ? spoken : base + (base.hasSuffix(" ") ? "" : " ") + spoken
    }

    /// What `transcript` says beyond the words already shown. The recognizer revises words in place (case,
    /// punctuation, the word itself), so their number is what holds; nothing when it has no more than that.
    static func unshownWords(of transcript: String, after shown: String) -> String {
        let spoken = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        let shownCount = wordStarts(in: shown).count
        guard shownCount > 0 else { return spoken }
        let starts = wordStarts(in: spoken)
        return starts.count > shownCount ? String(spoken[starts[shownCount]...]) : ""
    }

    /// Where each word begins, by the system's word boundaries (scripts without spaces included).
    private static func wordStarts(in text: String) -> [String.Index] {
        var starts: [String.Index] = []
        text.enumerateSubstrings(in: text.startIndex..., options: [.byWords, .substringNotRequired]) { _, range, _, _ in
            starts.append(range.lowerBound)
        }
        return starts
    }
}

struct ChatInputDraft {
    let text: String
    /// Kind-agnostic ids, in chip order — exactly what `sendMessage` carries.
    let attachmentIds: [String]
    let commandHint: ComposerCommandHint?
    /// Image paths / document chips for the optimistic user row, so an
    /// attachment-only send never paints an empty bubble.
    let optimisticImagePaths: [String]
    let optimisticDocuments: [StoreDocumentAttachment]

    var canSend: Bool {
        !text.isEmpty || !attachmentIds.isEmpty
    }

    var attachmentsForRequest: [String]? {
        attachmentIds.isEmpty ? nil : attachmentIds
    }
}

/// The composer when no model is chosen: what the chip says, and where sending leads instead of into a runtime error.
enum ComposerNoModel {
    enum Place: Equatable { case providers, modelPicker }

    /// Derived from the model the composer shows. Nil means the status is not known yet, which is not "no model".
    static func lacksModel(activeModel: String?) -> Bool {
        guard let activeModel else { return false }
        return activeModel.trimmingCharacters(in: .whitespaces).isEmpty
    }

    /// Providers with models to pick open the picker; none at all open Settings › Providers.
    static func place(hasChoices: Bool) -> Place { hasChoices ? .modelPicker : .providers }
}

enum ChatInputDraftBuilder {
    static func build(
        inputText: String,
        attachments: [PendingAttachment],
        commands: [ComposerSlashCommand]
    ) -> ChatInputDraft {
        let text = inputText.trimmingCharacters(in: .whitespacesAndNewlines)
        let confirmed = attachments.filter { $0.ipcId != nil }
        return ChatInputDraft(
            text: text,
            attachmentIds: confirmed.compactMap(\.ipcId),
            commandHint: ComposerSlashCommand.leadingCommand(in: text, commands: commands)?.hint,
            optimisticImagePaths: confirmed.filter { $0.kind == .image }.map(\.displayPath),
            optimisticDocuments: confirmed.filter { $0.kind == .document }.compactMap { attachment in
                guard let id = attachment.ipcId else { return nil }
                return StoreDocumentAttachment(
                    id: id,
                    filename: attachment.label,
                    chars: attachment.summary?.chars,
                    originalPath: attachment.summary?.originalPath,
                    reference: attachment.summary?.reference
                )
            }
        )
    }

    static func canSend(
        inputText: String,
        attachments: [PendingAttachment],
        isConnected: Bool
    ) -> Bool {
        guard isConnected else { return false }
        let trimmed = inputText.trimmingCharacters(in: .whitespacesAndNewlines)
        let hasText = !trimmed.isEmpty
        let hasAttachments = !attachments.isEmpty
        guard hasText || hasAttachments else { return false }
        if hasAttachments {
            return attachments.allSatisfy { $0.ipcId != nil }
        }
        return true
    }

    /// What the composer holds after a failed `@` start: the saved draft goes back only into an empty composer;
    /// anything typed or attached meanwhile stays, with the saved draft ahead of it.
    static func restoredComposer(
        savedText: String,
        currentText: String,
        savedAttachments: [PendingAttachment],
        currentAttachments: [PendingAttachment]
    ) -> (text: String, attachments: [PendingAttachment]) {
        let typed = currentText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "" : currentText
        let text = typed.isEmpty ? savedText : savedText + "\n" + typed
        let kept = Set(savedAttachments.map(\.id))
        return (text, savedAttachments + currentAttachments.filter { !kept.contains($0.id) })
    }

    /// Chips to restore after a failed send. Ids the runtime reported as
    /// expired (`attachment_missing`) are dropped — resending them can only
    /// fail again; the user re-attaches those files.
    static func restorableAttachments(
        _ attachments: [PendingAttachment],
        missingIds: [String]
    ) -> [PendingAttachment] {
        guard !missingIds.isEmpty else { return attachments }
        let missing = Set(missingIds)
        return attachments.filter { attachment in
            guard let id = attachment.ipcId else { return true }
            return !missing.contains(id)
        }
    }
}

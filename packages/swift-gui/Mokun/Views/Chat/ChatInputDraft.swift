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
    }

    /// Bumps whenever a message waits; a composer already on that chat takes it on change.
    private(set) var revision = 0
    @ObservationIgnored private var waiting: [String: Message] = [:]

    /// `uploaded` are the files the chat already took; those the runtime reports as gone are left out.
    func leave(for chat: String, text: String, uploaded: [StoreAttachment], missingIds: [String] = []) {
        let chips = uploaded.map { summary in
            var chip = PendingAttachment(
                sourcePath: summary.originalPath ?? "", thumbnail: nil, label: summary.label, kind: .document
            )
            chip.confirm(summary)
            return chip
        }
        waiting[chat] = Message(
            text: text,
            attachments: ChatInputDraftBuilder.restorableAttachments(chips, missingIds: missingIds)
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

    /// The composer whose dictation is running; the others ignore the transcript.
    static weak var dictationOwner: ComposerDraftState?

    let model = ChatInputViewModel()
    private let unsent: ComposerUnsentInbox
    var pendingAttachments: [PendingAttachment] = []
    private(set) var editingMessageId: String?
    private(set) var sessionId: String?
    /// Editing a sent message borrows the field; the draft from before waits here.
    @ObservationIgnored private var draftBeforeEdit = ""
    @ObservationIgnored private var returned: [String: Returned] = [:]
    @ObservationIgnored private var dictation: Dictation?
    /// The field as the running dictation last left it, and the words of it that are in there.
    @ObservationIgnored private var dictationShown: String?
    @ObservationIgnored private var dictationHeard = ""
    /// The person changed the field during the dictation: it is theirs from then on.
    @ObservationIgnored private var dictationEdited = false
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
        noteDictationEdit()
        // A chat that first gets its id keeps the field as it is, edit and dictation included.
        if let previous {
            // Unfinished words go to the dictation's chat when it ends, not into this draft.
            if let dictation, dictation.chat == previous, !dictationEdited {
                model.inputText = dictation.base
                dictationShown = dictation.base
                dictationHeard = ""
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
        giveBack(
            to: sessionId, text: message.text, attachments: message.attachments, editingMessageId: nil, error: nil
        )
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
        noteDictationEdit()
        guard !dictationEdited else { return }
        model.inputText = Self.dictationJoined(dictation.base, transcript)
        dictationShown = model.inputText
        dictationHeard = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Looks for the person's own changes while the dictation's chat holds the field.
    private func noteDictationEdit() {
        guard let dictation, dictation.chat == nil || dictation.chat == sessionId else { return }
        if model.inputText != (dictationShown ?? dictation.base) { dictationEdited = true }
    }

    /// Recording is over, with or without words.
    func endDictation() {
        dictation = nil
        dictationShown = nil
        dictationHeard = ""
        dictationEdited = false
    }

    func finishDictation(_ transcript: String, of finished: Dictation) {
        noteDictationEdit()
        // An edited field already holds the words it showed: only later ones are added to it.
        let unshown = dictationEdited ? Self.unshownWords(of: transcript, after: dictationHeard) : nil
        endDictation()
        guard !holds(finished.chat), let key = finished.chat else {
            model.inputText = unshown.map { Self.dictationJoined(model.inputText, $0) }
                ?? Self.dictationJoined(finished.base, transcript)
            return
        }
        var waiting = returned[key] ?? Returned()
        waiting.dictated = Self.dictationJoined(waiting.dictated, unshown ?? transcript)
        returned[key] = waiting
    }

    func viewAppeared() {
        views += 1
    }

    /// A dictation never runs on without a field on screen: a running one is stopped, one still waiting
    /// to start (permission prompt, speech model) is stopped as soon as it records.
    func viewDisappeared(
        isRecording: @escaping @MainActor @Sendable () -> Bool,
        stop: @escaping @MainActor @Sendable () -> Void,
        clearError: @escaping @MainActor @Sendable () -> Void
    ) {
        views -= 1
        guard Self.dictationOwner === self else { return }
        if isRecording() { return stopUnasked(isRecording: isRecording, stop: stop, clearError: clearError) }
        guard dictation != nil else { return }
        onNextChange(of: isRecording) {
            guard self.views <= 0, isRecording() else { return }
            self.stopUnasked(isRecording: isRecording, stop: stop, clearError: clearError)
        }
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

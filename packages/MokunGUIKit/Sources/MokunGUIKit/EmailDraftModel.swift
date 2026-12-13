import Foundation
import Observation

/// Local, editable copy of one `presentation.emailDraft`. Seeded once per
/// message; later runtime upserts only replace it while it has no unsaved
/// edits, so typing is never clobbered. Edits save debounced via `saver`.
@MainActor
@Observable
public final class EmailDraftModel {
    public typealias Saver = @MainActor (EmailDraftFields) async -> EmailDraftSaveResult

    public var toText: String
    public var ccText: String
    public var bccText: String
    public var subject: String
    public var body: String
    /// Last `mailto:` URL the runtime built for the saved fields.
    public private(set) var mailtoUrl: String
    public var failure: String?

    @ObservationIgnored public var saver: Saver?
    @ObservationIgnored private let debounce: Duration
    @ObservationIgnored private var lastSaved: EmailDraftFields
    @ObservationIgnored private var debounceTask: Task<Void, Never>?
    @ObservationIgnored private var inFlight: Task<Void, Never>?

    /// How long a draft edit settles before it is saved.
    /// @provenance design
    public static let defaultDebounce: Duration = .milliseconds(600)

    public init(seed: EmailDraftPresentation, debounce: Duration = defaultDebounce) {
        toText = EmailDraftFields.recipientText(seed.to)
        ccText = EmailDraftFields.recipientText(seed.cc)
        bccText = EmailDraftFields.recipientText(seed.bcc)
        subject = seed.subject
        body = seed.body
        mailtoUrl = seed.mailtoUrl
        lastSaved = seed.fields
        self.debounce = debounce
    }

    /// What the rows currently say, as the wire fields.
    public var fields: EmailDraftFields {
        EmailDraftFields(
            to: EmailDraftFields.recipients(from: toText),
            cc: EmailDraftFields.recipients(from: ccText),
            bcc: EmailDraftFields.recipients(from: bccText),
            subject: subject,
            body: body
        )
    }

    public var hasUnsavedEdits: Bool { fields != lastSaved || inFlight != nil }

    /// A runtime upsert of the same message: replace the local copy only when
    /// nothing local is unsaved or in flight and the runtime copy differs.
    public func adopt(_ incoming: EmailDraftPresentation) {
        guard !hasUnsavedEdits, incoming.fields != lastSaved else { return }
        toText = EmailDraftFields.recipientText(incoming.to)
        ccText = EmailDraftFields.recipientText(incoming.cc)
        bccText = EmailDraftFields.recipientText(incoming.bcc)
        subject = incoming.subject
        body = incoming.body
        mailtoUrl = incoming.mailtoUrl
        lastSaved = incoming.fields
        failure = nil
    }

    /// Call after any field changed: (re)starts the debounce when there is something to save.
    public func fieldsChanged() {
        debounceTask?.cancel()
        debounceTask = nil
        guard fields != lastSaved else { return }
        let delay = debounce
        debounceTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled, let self else { return }
            await self.startSave().value
        }
    }

    /// Saves everything pending and reports whether the runtime holds the
    /// current fields (so `mailtoUrl` is current).
    public func flush() async -> Bool {
        debounceTask?.cancel()
        debounceTask = nil
        while fields != lastSaved || inFlight != nil {
            await startSave().value
            if failure != nil { return false }
        }
        return true
    }

    /// Leaving the screen stops the timer but never drops an edit.
    public func cancelPendingWork() {
        debounceTask?.cancel()
        debounceTask = nil
        if fields != lastSaved, inFlight == nil { _ = startSave() }
    }

    private func startSave() -> Task<Void, Never> {
        if let inFlight { return inFlight }
        let snapshot = fields
        let task = Task { [self] in
            let result = await saver?(snapshot) ?? EmailDraftSaveResult(success: false)
            inFlight = nil
            if result.success {
                lastSaved = snapshot
                if let url = result.mailtoUrl, !url.isEmpty { mailtoUrl = url }
                failure = nil
                if fields != lastSaved { fieldsChanged() }
            } else {
                failure = result.reason ?? String(localized: "The draft could not be saved.", bundle: .module)
            }
        }
        inFlight = task
        return task
    }
}

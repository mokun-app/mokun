// DesignImageEditor.swift
// What a picked picture offers beyond a box (`DesignElementKind.image`): another file in its place, how it
// fills its box, its description for screen readers. The fit is a style edit of the open edit session
// (`DesignEditStore.setStyle`, previewed and saved like any other); replacing and describing are written at
// once — the runtime refuses a preview of them — after the session's drafts, and the page loads like after any
// write. The runtime owns every rule (which files, how long a description may be).

import Foundation
import Observation

/// How a picture fills its box: the two choices the bar offers, as the CSS `object-fit` values they write.
enum DesignImageFit: String, CaseIterable, Identifiable {
    case fill = "cover"
    case fit = "contain"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .fill: String(localized: "designImage.fill", defaultValue: "Fill", comment: "A picture covers its whole box and may be cropped")
        case .fit: String(localized: "designImage.fit", defaultValue: "Fit", comment: "A picture shows whole inside its box")
        }
    }

    var symbol: String {
        switch self {
        case .fill: "arrow.up.left.and.arrow.down.right"
        case .fit: "arrow.down.right.and.arrow.up.left"
        }
    }

    /// The choice a computed `object-fit` is; the other values (`fill`, `none`, `scale-down`) are neither.
    static func current(_ css: String) -> DesignImageFit? {
        DesignImageFit(rawValue: css.trimmingCharacters(in: .whitespaces))
    }
}

@MainActor
@Observable
final class DesignImageEditor {
    /// A file is being attached or written.
    private(set) var isWorking = false
    /// The description written in this session, by the picture's selector: the pick still carries the old one.
    private(set) var writtenAlt: [String: String] = [:]

    @ObservationIgnored weak var edits: DesignEditStore?

    /// The longest description the runtime keeps, in characters.
    /// @provenance contract
    static let altLimit = 500

    /// The fit the picture shows now: the open draft, else what the page computes.
    func fit(of image: DesignPickedImage) -> DesignImageFit? {
        DesignImageFit.current(edits?.draftStyle["object-fit"] ?? image.objectFit)
    }

    /// The description the picture has now.
    func alt(of image: DesignPickedImage) -> String {
        writtenAlt[image.selector] ?? image.alt ?? ""
    }

    func setFit(_ fit: DesignImageFit) {
        edits?.setStyle("object-fit", fit.rawValue)
    }

    /// Puts the file at `url` in the picture's place: attached through the chat's attachment plane, then written.
    func replace(with url: URL) async {
        guard let edits, let client = edits.client, let page = edits.page, let image = edits.target?.image, !isWorking else { return }
        isWorking = true
        defer { isWorking = false }
        await edits.flush()
        do {
            switch try await client.attachDesignImage(path: url.path, sessionId: page.sessionId) {
            case .rejected(_, let reason):
                edits.setErrorFromWrite(reason)
            case .attached(let attachment):
                try await write(.image(selector: image.selector, attachmentId: attachment.id), page: page, client: client)
            }
        } catch {
            edits.setErrorFromWrite(DesignEditStore.saveMessage(error))
        }
    }

    /// Writes the description; an empty one marks the picture decorative.
    func setAlt(_ text: String) async {
        guard let edits, let client = edits.client, let page = edits.page, let image = edits.target?.image, !isWorking else { return }
        let value = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.altLimit))
        guard value != alt(of: image) else { return }
        isWorking = true
        defer { isWorking = false }
        await edits.flush()
        do {
            try await write(.attribute(selector: image.selector, name: "alt", value: value), page: page, client: client)
            writtenAlt[image.selector] = value
        } catch {
            edits.setErrorFromWrite(DesignEditStore.saveMessage(error))
        }
    }

    /// A page change: no description written on another page applies.
    func reset() {
        writtenAlt = [:]
    }

    private func write(_ change: DesignEditRequest, page: DesignActionTarget, client: any DesignRefineClient) async throws {
        guard let edits else { return }
        let answer = try await client.editDesignPage(
            ref: page.ref, edit: change, preview: false, expectedModifiedAtMs: edits.writeBaseline(), sessionId: page.sessionId
        )
        guard edits.page == page else { return }
        if let stamp = answer.modifiedAtMs { edits.noteWritten(stamp) }
        edits.preview?.reload()
    }
}

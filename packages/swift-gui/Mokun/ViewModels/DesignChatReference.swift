// DesignChatReference.swift
// The picked element as the chat's context: while an element (or a collection) is picked in Edit mode, the
// composer of the page's chat shows it as a reference chip. It is provisional — `DesignSelectStore` owns
// when it exists (`chatReference`) and admits it to the runtime only when a message is sent; this is what the
// composer reads to draw it and to name the chat it belongs to.

import Foundation

struct DesignChatReference: Equatable {
    let pick: DesignPreviewPick
    let page: DesignPreviewPage
    /// The chat that owns the page, the one whose composer shows the chip.
    let sessionId: String

    /// The chip's content: the element's tag, what it shows, and how many more were collected with it.
    var chip: AttachmentReference {
        let extra = pick.selection.count - 1
        let caption = extra > 0 ? "\(pick.label) +\(extra)" : pick.label
        return AttachmentReference(
            kind: "design", url: page.ref, title: page.title,
            tag: (pick.element["tag"] as? String)?.lowercased() ?? "element", selector: pick.selector, name: caption
        )
    }
}

extension DesignTabStore {
    /// The reference the composer of chat `displayedSessionId` shows now; nil when nothing is referenced or
    /// the page belongs to another chat (that chat's composer shows it).
    func chatReference(forChat displayedSessionId: String?) -> DesignChatReference? {
        guard let displayedSessionId, !displayedSessionId.isEmpty, let page = shownPage, let pick = select.chatReference else { return nil }
        let owner = page.sessionId.isEmpty ? displayedSessionId : page.sessionId
        return owner == displayedSessionId ? DesignChatReference(pick: pick, page: page, sessionId: owner) : nil
    }
}

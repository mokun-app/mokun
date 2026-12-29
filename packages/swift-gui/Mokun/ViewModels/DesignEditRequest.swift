// DesignEditRequest.swift
// What the edit session works on and what it sends: the picked element (`DesignEditTarget`) and one
// `editDesignPage` change (`DesignEditRequest`). `DesignEditStore` holds the drafts and writes them.

import Foundation

/// The element Edit mode works on: its pin anchor plus what the page shows.
struct DesignEditTarget: Equatable {
    let anchor: DesignPinAnchor
    /// The element's own text when it holds text only.
    let text: String?
    /// Computed values of the properties Edit mode offers.
    let style: [String: String]
    /// The text nodes of an element that holds text between inline markup (`<strong>`, `<em>`…), in
    /// document order; it carries these instead of `text`.
    var runs: [String]? = nil
    /// The picture facts when the element is an image (`DesignElementKind.image`).
    var image: DesignPickedImage? = nil

    /// The selector a style property is written to: an image's fit belongs to the `<img>`, which a picked
    /// `<picture>` does not share a selector with.
    func styleSelector(for property: String) -> String {
        property == "object-fit" ? (image?.selector ?? anchor.selector) : anchor.selector
    }

    /// `draft` as the one style edit per selector it needs.
    func styleEdits(_ draft: [String: String]) -> [DesignEditRequest] {
        Dictionary(grouping: draft.keys, by: styleSelector(for:))
            .sorted { $0.key < $1.key }
            .map { selector, names in .style(selector: selector, props: draft.filter { names.contains($0.key) }) }
    }
}

/// One `editDesignPage` change.
enum DesignEditRequest: Equatable {
    case style(selector: String, props: [String: String])
    /// The same style on every element like the one `selector` names; `previous` holds the picked
    /// element's own values before this editing, by which the runtime tells what was set differently.
    case alikeStyle(selector: String, props: [String: String], previous: [String: String])
    /// An attribute of the element `selector` names (`alt`); the runtime refuses a preview of it.
    case attribute(selector: String, name: String, value: String)
    /// Replaces the picture `selector` names with the attached file `attachmentId`.
    case image(selector: String, attachmentId: String)
    /// `selector`: the picker's selector of the element that shows `from`.
    case text(from: String, to: String, selector: String? = nil)
    /// One `{from, to}` per text node of the inline-markup element `selector` names.
    case textRuns(selector: String, from: [String], to: [String])
    case tokens([String: String])
    /// A control the page declares (`DesignTweak`); the runtime converts the value to CSS or an attribute.
    case tweak(id: String, value: DesignTweakValue)
    /// A direct-manipulation gesture the page agent finished (reorder, spacing, resize, align); its `edit` goes on as it is.
    case direct(DesignDirectEdit)

    /// What an in-flight preview of this kind replaces: only the newest draft of a channel is shown.
    var channel: String {
        switch self {
        case .style, .alikeStyle: return "style"
        case .attribute(_, let name, _): return "attribute:\(name)"
        case .image: return "image"
        case .text, .textRuns: return "text"
        case .tokens: return "tokens"
        case .tweak(let id, _): return "tweak:\(id)"
        case .direct: return "direct"
        }
    }

    var wireValue: [String: Any] {
        switch self {
        case .style(let selector, let props): return ["kind": "style", "selector": selector, "props": props]
        case .alikeStyle(let selector, let props, let previous):
            return ["kind": "style", "selector": selector, "props": props, "alike": true, "previous": previous]
        case .attribute(let selector, let name, let value):
            return ["kind": "attribute", "selector": selector, "name": name, "value": value]
        case .image(let selector, let attachmentId): return ["kind": "image", "selector": selector, "attachmentId": attachmentId]
        case .text(let from, let to, let selector):
            var value: [String: Any] = ["kind": "text", "from": from, "to": to]
            if let selector { value["selector"] = selector }
            return value
        case .textRuns(let selector, let from, let to):
            return ["kind": "text", "selector": selector, "runs": zip(from, to).map { ["from": $0, "to": $1] }]
        case .tokens(let vars): return ["kind": "tokens", "vars": vars]
        case .tweak(let id, let value): return ["kind": "tweak", "id": id, "value": value.wireValue]
        case .direct(let gesture): return gesture.edit
        }
    }

    /// The edit kind a paint moment is named by (`editDesignPage` `edit.kind`).
    var momentKind: String { wireValue["kind"] as? String ?? "edit" }

    /// One moment's name for a save of several writes: its distinct kinds in order (`style_text`).
    static func momentVariant(_ changes: [DesignEditRequest]) -> String {
        var kinds: [String] = []
        for kind in changes.map(\.momentKind) where !kinds.contains(kind) { kinds.append(kind) }
        return kinds.joined(separator: "_")
    }
}

extension DesignEditRequest {
    /// Words the user typed.
    var isText: Bool {
        switch self {
        case .text, .textRuns: return true
        default: return false
        }
    }

    var isAlike: Bool {
        if case .alikeStyle = self { return true }
        return false
    }

    /// The change finds its target on a page that changed meanwhile: text names what it replaces, tokens
    /// and controls go by name, a style by an id (a positional selector may now name another element).
    var holdsOnAnotherPage: Bool {
        switch self {
        case .text, .textRuns, .tokens, .tweak: return true
        case .style(let selector, _), .alikeStyle(let selector, _, _): return selector.hasPrefix("#") && !selector.contains(":nth")
        case .attribute, .image, .direct: return false
        }
    }

    /// The loaded page shows this write by itself once saved: typed text and moved elements are in its
    /// document, rules are in the sheet `answer` carries. Attributes, pictures and controls need a load.
    func isDrawnByPage(_ answer: DesignEditAnswer) -> Bool {
        switch self {
        case .text, .textRuns: return true
        case .style, .alikeStyle, .tokens, .direct: return answer.css != nil
        case .attribute, .image, .tweak: return false
        }
    }
}

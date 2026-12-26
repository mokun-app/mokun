// DesignPreviewAgent.swift
// The Design preview's page agent protocol (runtime `design-preview-agent/`,
// fixture `contracts/design-preview-agent.json`) and the route the native
// view loads pages through. The agent posts to the `mokunDesignPreview`
// message handler and receives through `window.mokunDesignPreview.receive(msg)`.
// The runtime injects it into every design page it serves with
// `?view=design` (Tauri's iframe uses that copy); the native view runs its own
// embedded copy (`designPreviewAgentSource`, generated) in a content world the
// page cannot reach, and the handler exists only there — the injected copy
// finds no handler and stays silent. The decoders stay tolerant anyway:
// everything decoded here is data (the runtime re-validates whatever it stores
// or admits). Mirrors Tauri `@mokun/runtime/design-preview-agent` protocol types.

import MokunGUIKit
import CoreGraphics
import Foundation

/// The message handler the page agent posts to.
let designPreviewAgentChannel = "mokunDesignPreview"

/// The most elements one selection holds (`selectionMaxElements` in the contract).
let designSelectionMaxElements = 12

/// A box in the page's viewport, CSS px.
struct DesignPreviewRect: Equatable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    static func decode(_ value: Any?) -> DesignPreviewRect? {
        guard let record = value as? [String: Any] else { return nil }
        guard let x = DesignPreviewWire.number(record["x"]), let y = DesignPreviewWire.number(record["y"]),
              let width = DesignPreviewWire.number(record["width"]), let height = DesignPreviewWire.number(record["height"])
        else { return nil }
        return DesignPreviewRect(x: x, y: y, width: max(0, width), height: max(0, height))
    }

    var wireValue: [String: Any] { ["x": x, "y": y, "width": width, "height": height] }
}

/// The element the user picked in the page, as the agent described it.
struct DesignPreviewPick: Equatable {
    /// `reference`, `edit` or `comment` — the mode the pick answered.
    let purpose: String
    /// The describe-element result, passed on untouched (the runtime validates it).
    let element: [String: Any]
    let selector: String
    let label: String
    /// The element's own text when it holds text only (Edit mode).
    let text: String?
    /// Computed values of the properties Edit mode offers.
    let style: [String: String]
    /// The whole selection, primary first (`picked.elements`, at most `designSelectionMaxElements`);
    /// empty from an older agent — the selection is then `element`.
    var elements: [[String: Any]] = []
    /// The click added or took out an element and the agent kept its mode on (`picked.collecting`).
    var collecting = false
    /// The text nodes of an element that holds text between inline markup (`style.runs`), in place of `text`.
    var runs: [String]? = nil
    /// An `<img>` or a `<picture>` holding one: what the page agent read of the picture (`picked.image`).
    var image: DesignPickedImage? = nil

    /// The elements the pick names, primary first.
    var selection: [[String: Any]] { elements.isEmpty ? [element] : elements }

    var rect: DesignPreviewRect? { DesignPreviewRect.decode(element["rect"]) }
    var viewport: CGSize { DesignPreviewWire.size(element["viewport"]) ?? .zero }

    /// The comment-pin anchor (`DomCommentAnchor`) of this element.
    var anchor: DesignPinAnchor? {
        DesignPinAnchor.decode([
            "selector": selector,
            "label": label,
            "rect": rect?.wireValue ?? [:],
            "viewport": ["width": viewport.width, "height": viewport.height]
        ])
    }

    static func == (lhs: DesignPreviewPick, rhs: DesignPreviewPick) -> Bool {
        lhs.purpose == rhs.purpose && lhs.selector == rhs.selector && lhs.label == rhs.label
            && lhs.text == rhs.text && lhs.style == rhs.style && lhs.runs == rhs.runs && lhs.image == rhs.image
            && NSDictionary(dictionary: lhs.element).isEqual(to: rhs.element)
            && NSArray(array: lhs.elements).isEqual(to: rhs.elements)
    }
}

/// The picture facts of an Edit pick of an `<img>` (or a `<picture>` holding one): the image's own selector (what the
/// image, alt and fit edits address — for a picked `<picture>` it is not the pick's), the attributes as the
/// page source writes them, the computed fit and whether the page chooses the file itself (`srcset`, `<source>`).
struct DesignPickedImage: Equatable {
    let selector: String
    let src: String
    /// The absolute URL the page loaded.
    var currentSrc: String? = nil
    /// Nil when the attribute is absent, empty for a decorative picture.
    var alt: String? = nil
    /// The computed `object-fit`; `fill` when the page sets none.
    var objectFit = "fill"
    var srcset = false
    var inPicture = false

    /// The same picture after its element moved from `old` to `new` (a reorder renumbers `:nth-of-type`).
    func retargeted(from old: String, to new: String) -> DesignPickedImage {
        guard selector == old else { return self }
        return DesignPickedImage(
            selector: new, src: src, currentSrc: currentSrc, alt: alt, objectFit: objectFit, srcset: srcset, inPicture: inPicture
        )
    }

    /// Tolerant: anything without a selector is no image.
    static func decode(_ value: Any?) -> DesignPickedImage? {
        guard let record = value as? [String: Any], let selector = record["selector"] as? String, !selector.isEmpty else { return nil }
        return DesignPickedImage(
            selector: selector,
            src: record["src"] as? String ?? "",
            currentSrc: record["currentSrc"] as? String,
            alt: record["alt"] as? String,
            objectFit: (record["objectFit"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "fill",
            srcset: record["srcset"] as? Bool ?? false,
            inPicture: record["inPicture"] as? Bool ?? false
        )
    }
}

extension DesignPreviewPick {
    /// How long a shown text may be in a name, in characters (graphemes).
    static let nameMaxCharacters = 40

    /// What the user calls the element: the text it shows (its accessible name, its text, a field's
    /// placeholder), else a plain word for what it is — never a tag name.
    static func displayName(of element: [String: Any]) -> String {
        let attributes = element["attributes"] as? [String: String] ?? [:]
        let candidates = [element["name"] as? String, element["text"] as? String, attributes["aria-label"], attributes["alt"],
                          attributes["title"], attributes["placeholder"]]
        let shown = candidates.lazy.compactMap { $0?.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
            .first { !$0.isEmpty }
        if let shown {
            return shown.count > nameMaxCharacters ? String(shown.prefix(nameMaxCharacters - 1)) + "…" : shown
        }
        return kindWord(tag: (element["tag"] as? String ?? "").lowercased(), role: element["role"] as? String)
    }

    /// Keyed: the same English words name other things in the catalog ("Link" is also a verb there).
    private static func kindWord(tag: String, role: String?) -> String {
        switch role ?? tag {
        case "img", "image", "picture", "svg", "canvas", "figure":
            return String(localized: "pickedElement.image", defaultValue: "Image", comment: "A picked page element that shows no text")
        case "video":
            return String(localized: "pickedElement.video", defaultValue: "Video", comment: "A picked page element that shows no text")
        case "input", "textarea", "select", "textbox", "searchbox", "combobox":
            return String(localized: "pickedElement.field", defaultValue: "Field", comment: "A picked page element that shows no text")
        case "button":
            return String(localized: "pickedElement.button", defaultValue: "Button", comment: "A picked page element that shows no text")
        case "a", "link":
            return String(localized: "pickedElement.link", defaultValue: "Link", comment: "A picked page element that shows no text")
        default:
            return String(localized: "pickedElement.other", defaultValue: "Element", comment: "A picked page element that shows no text")
        }
    }
}

/// Why the page agent took no Edit pick: the element is outside what a selector of the page source can name.
enum DesignPreviewPickRefusal: String, Equatable {
    case shadow, frame

    /// What the user is told; the pick mode stays on for another element.
    var message: String {
        switch self {
        case .shadow: return String(localized: "This element is inside a component the page hides, so it can't be picked here.")
        case .frame: return String(localized: "This element is inside an embedded frame, so it can't be picked here.")
        }
    }
}

/// agent → host.
enum DesignPreviewAgentMessage: Equatable {
    case ready(url: String, title: String, scroll: CGPoint, viewport: CGSize)
    case scroll(CGPoint)
    case picked(DesignPreviewPick)
    case selectionRect(rect: DesignPreviewRect?, viewport: CGSize)
    case escape
    /// `in`, `out`, `reset` or `fit`.
    case zoomKey(String)
    /// ⌘Z / ⇧⌘Z typed in the page outside any text field.
    case historyKey(DesignHistoryStep)
    /// A bare lowercase letter typed in the page while a pick mode was on and no text was typed; the host maps it to a page mode.
    case pageKey(String)
    /// A deck page's shown slide (zero-based) and the deck's length; other pages never send it.
    case deck(index: Int, total: Int)
    /// A motion page's film (seconds); other pages never send it.
    case motion(DesignMotionState)
    /// An Edit pick the page refused; the mode stays on for another pick.
    case pickRefused(DesignPreviewPickRefusal)
    /// The user typed in the element `setTextEditing` named: its text now (trimmed), and, for an element
    /// with inline markup, its text nodes (`runs`).
    case textEdited(selector: String, text: String, runs: [String]? = nil)
    /// Enter or Tab while typing in `selector`: the typing is done and the page wrote no line break.
    case textDone(selector: String)
    /// The click landed on empty page area while the sticky edit mode was on: the selection is gone.
    case deselected
    /// A direct-manipulation gesture the user finished in Edit mode (`setDirectEdit` on).
    case directEdit(DesignDirectEdit)

    /// Tolerant: unknown kinds and malformed payloads are dropped (nil).
    static func decode(_ body: Any) -> DesignPreviewAgentMessage? {
        guard let message = DesignPreviewWire.envelope(body) else { return nil }
        let (kind, payload) = message
        switch kind {
        case "ready":
            return .ready(
                url: payload["url"] as? String ?? "",
                title: payload["title"] as? String ?? "",
                scroll: DesignPreviewWire.point(payload["scroll"]) ?? .zero,
                viewport: DesignPreviewWire.size(payload["viewport"]) ?? .zero
            )
        case "scroll":
            guard let point = DesignPreviewWire.point(payload) ?? DesignPreviewWire.point(payload["scroll"]) else { return nil }
            return .scroll(point)
        case "picked":
            guard let element = payload["element"] as? [String: Any],
                  let selector = payload["selector"] as? String, !selector.isEmpty else { return nil }
            let label = DesignPreviewPick.displayName(of: element)
            let (text, style) = DesignPreviewWire.style(payload["style"])
            return .picked(DesignPreviewPick(
                purpose: payload["purpose"] as? String ?? "reference",
                element: element,
                selector: selector,
                label: label,
                text: text,
                style: style,
                elements: Array((payload["elements"] as? [[String: Any]] ?? []).prefix(designSelectionMaxElements)),
                collecting: payload["collecting"] as? Bool ?? false,
                runs: DesignPreviewWire.runs(payload["style"]) ?? DesignPreviewWire.runs(payload),
                image: DesignPickedImage.decode(payload["image"])
            ))
        case "selectionRect":
            return .selectionRect(
                rect: DesignPreviewRect.decode(payload["rect"]),
                viewport: DesignPreviewWire.size(payload["viewport"]) ?? .zero
            )
        case "escape":
            return .escape
        case "deselected":
            return .deselected
        case "zoomKey":
            guard let key = payload["key"] as? String, ["in", "out", "reset", "fit"].contains(key) else { return nil }
            return .zoomKey(key)
        case "historyKey":
            guard let step = (payload["direction"] as? String).flatMap(DesignHistoryStep.init(rawValue:)) else { return nil }
            return .historyKey(step)
        case "pageKey":
            guard let key = payload["key"] as? String, key.count == 1, key == key.lowercased() else { return nil }
            return .pageKey(key)
        case "deck":
            guard let index = DesignPreviewWire.number(payload["index"]), let total = DesignPreviewWire.number(payload["total"]),
                  total >= 1, index >= 0, total < 100_000 else { return nil }
            return .deck(index: Int(min(index, total - 1)), total: Int(total))
        case "motion":
            return DesignMotionState.decode(payload).map(DesignPreviewAgentMessage.motion)
        case "pickRefused":
            guard payload["purpose"] as? String == "edit",
                  let reason = (payload["reason"] as? String).flatMap(DesignPreviewPickRefusal.init(rawValue:)) else { return nil }
            return .pickRefused(reason)
        case "textEdited":
            guard let selector = payload["selector"] as? String, !selector.isEmpty,
                  let text = payload["text"] as? String ?? DesignPreviewWire.runs(payload)?.joined() else { return nil }
            return .textEdited(selector: selector, text: text, runs: DesignPreviewWire.runs(payload))
        case "textDone":
            guard let selector = payload["selector"] as? String, !selector.isEmpty else { return nil }
            return .textDone(selector: selector)
        case "directEdit":
            guard let edit = payload["edit"] as? [String: Any], edit["kind"] is String else { return nil }
            return .directEdit(DesignDirectEdit(edit: edit, selection: payload["selection"] as? [String] ?? []))
        default:
            return nil
        }
    }
}

/// A finished gesture: `edit` is exactly the `edit` of `editDesignPage` (reorder, spacing,
/// resize, align); `selection` names the moved element after a reorder.
struct DesignDirectEdit: Equatable {
    let edit: [String: Any]
    let selection: [String]

    static func == (lhs: DesignDirectEdit, rhs: DesignDirectEdit) -> Bool {
        NSDictionary(dictionary: lhs.edit).isEqual(to: rhs.edit) && lhs.selection == rhs.selection
    }
}

/// A move of a deck page's stage (`deckGo`); `goto` takes a zero-based slide.
enum DesignPreviewDeckCommand: Equatable {
    case next, prev
    case goto(Int)
}

/// What the page agent captures clicks for.
enum DesignPreviewMode: String, Equatable {
    case none, reference, edit, comment
}

/// A numbered comment pin the agent draws on the page.
struct DesignPreviewMarker: Equatable {
    let n: Int
    let selector: String
    let label: String?

    var wireValue: [String: Any] {
        var value: [String: Any] = ["n": n, "selector": selector]
        if let label { value["label"] = label }
        return value
    }

    /// Open pins whose element is in the page, in stored order, numbered from 1 — the numbers the Comments panel shows.
    static func openPins(_ pins: DesignPins) -> [DesignPreviewMarker] {
        pins.attachedOpenPins.enumerated().map { index, pin in
            DesignPreviewMarker(n: index + 1, selector: pin.anchor.selector, label: pin.anchor.label)
        }
    }
}

/// The leaf element the page lets the user type into, with the draft it shows.
struct DesignTextEditing: Equatable {
    let selector: String
    let text: String
    /// An element with inline markup is typed into by its text nodes.
    var runs: [String]? = nil

    init(selector: String, text: String) {
        self.selector = selector
        self.text = text
    }

    init(selector: String, runs: [String]) {
        self.selector = selector
        text = runs.joined()
        self.runs = runs
    }
}

/// host → agent.
enum DesignPreviewHostMessage: Equatable {
    /// `sticky`: the mode stays on after a pick (a plain click picks, empty page area deselects).
    case setMode(DesignPreviewMode, sticky: Bool = false)
    case setMarkers([DesignPreviewMarker])
    case setSelection(String?)
    case setPreviewStyles(String?)
    /// The unsaved `<html>` attribute tweaks (name → value, `nil` removes the attribute); `nil` restores them all.
    case setPreviewAttributes([String: String?]?)
    case scrollTo(CGPoint)
    case deckGo(DesignPreviewDeckCommand)
    case motionGo(DesignPreviewMotionCommand)
    /// Type into the page: the element becomes editable in place and shows the draft; `nil` ends it and keeps what was typed.
    case setTextEditing(DesignTextEditing?)
    /// Turns the page's direct-manipulation gestures on (Edit mode with a selection) or off.
    case setDirectEdit(Bool)
    /// The pointer moved onto a native control drawn over the page: the page drops its hover.
    case pointerLeft

    var wireValue: [String: Any] {
        switch self {
        case .setMode(let mode, let sticky):
            return DesignPreviewWire.message("setMode", sticky ? ["mode": mode.rawValue, "sticky": true] : ["mode": mode.rawValue])
        case .setMarkers(let markers):
            return DesignPreviewWire.message("setMarkers", ["markers": markers.map(\.wireValue)])
        case .setSelection(let selector):
            return DesignPreviewWire.message("setSelection", ["selector": selector ?? NSNull()])
        case .setPreviewStyles(let css):
            return DesignPreviewWire.message("setPreviewStyles", ["css": css ?? NSNull()])
        case .setPreviewAttributes(let attributes):
            let wire: Any = attributes.map { map in
                map.mapValues { value -> Any in value.map { $0 as Any } ?? NSNull() }
            } ?? NSNull()
            return DesignPreviewWire.message("setPreviewAttributes", ["attributes": wire])
        case .deckGo(let command):
            switch command {
            case .next: return DesignPreviewWire.message("deckGo", ["command": "next"])
            case .prev: return DesignPreviewWire.message("deckGo", ["command": "prev"])
            case .goto(let index): return DesignPreviewWire.message("deckGo", ["command": "goto", "index": index])
            }
        case .motionGo(let command):
            return command.wireValue
        case .scrollTo(let point):
            return DesignPreviewWire.message("scrollTo", ["x": Double(point.x), "y": Double(point.y)])
        case .setTextEditing(let editing):
            guard let editing else { return DesignPreviewWire.message("setTextEditing", ["selector": NSNull()]) }
            if let runs = editing.runs { return DesignPreviewWire.message("setTextEditing", ["selector": editing.selector, "runs": runs]) }
            return DesignPreviewWire.message("setTextEditing", ["selector": editing.selector, "text": editing.text])
        case .setDirectEdit(let enabled):
            return DesignPreviewWire.message("setDirectEdit", ["enabled": enabled])
        case .pointerLeft:
            return DesignPreviewWire.message("pointerLeft", [:])
        }
    }
}

/// The envelope and the tolerant readers both directions share.
enum DesignPreviewWire {
    /// The message's kind key (the runtime fixture's discriminator).
    static let kindKey = "type"

    static func message(_ kind: String, _ payload: [String: Any]) -> [String: Any] {
        payload.merging([kindKey: kind]) { _, kind in kind }
    }

    /// The kind and its payload: an object (or its JSON text), flat
    /// (`{type, ...}`) or nested (`{type, payload}`).
    static func envelope(_ body: Any) -> (String, [String: Any])? {
        var body = body
        if let text = body as? String, let data = text.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) {
            body = parsed
        }
        guard let record = body as? [String: Any] else { return nil }
        guard let kind = (record[kindKey] ?? record["kind"]) as? String, !kind.isEmpty else { return nil }
        return (kind, record["payload"] as? [String: Any] ?? record)
    }

    static func number(_ value: Any?) -> Double? {
        guard let number = (value as? NSNumber)?.doubleValue, number.isFinite else { return nil }
        return number
    }

    static func point(_ value: Any?) -> CGPoint? {
        guard let record = value as? [String: Any], let x = number(record["x"]), let y = number(record["y"]) else { return nil }
        return CGPoint(x: x, y: y)
    }

    static func size(_ value: Any?) -> CGSize? {
        guard let record = value as? [String: Any],
              let width = number(record["width"]), let height = number(record["height"]) else { return nil }
        return CGSize(width: max(0, width), height: max(0, height))
    }

    /// The text nodes an inline-markup element reports (`runs`, a list of strings; none when absent or empty).
    static func runs(_ value: Any?) -> [String]? {
        guard let runs = (value as? [String: Any])?["runs"] as? [String], !runs.isEmpty else { return nil }
        return runs
    }

    /// Edit mode's facts: `{text?, style: {…}}` (runtime `PageElementStyle`) or a flat property map.
    static func style(_ value: Any?) -> (text: String?, style: [String: String]) {
        guard let record = value as? [String: Any] else { return (nil, [:]) }
        let text = (record["text"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let raw = record["style"] as? [String: Any] ?? record.filter { $0.key != "text" }
        return (text, raw.compactMapValues { $0 as? String })
    }
}

extension DesignPreviewRoute {
    /// The page a route URL shows (the agent's `ready {url}`): its ref in the
    /// chat's folder and the version it carries — only inside `folder` (the
    /// opened page's), where navigation is confined anyway.
    static func shownPage(of url: URL, sessionId: String, folder: String?) -> DesignPreviewShownPage? {
        guard isInside(url, prefix: folder) else { return nil }
        let chatPrefix = "/\(sessionId)/"
        let path = url.path
        guard !sessionId.isEmpty, path.hasPrefix(chatPrefix) else { return nil }
        let ref = String(path.dropFirst(chatPrefix.count))
        guard !ref.isEmpty, !ref.hasSuffix("/") else { return nil }
        return DesignPreviewShownPage(ref: ref, version: version(of: url))
    }
}

/// What the web view shows: the page a load opened, or the one a link in it led to.
struct DesignPreviewShownPage: Equatable {
    let ref: String
    /// An earlier version's id; nil = the current file.
    let version: String?
}

// BEGIN GENERATED design-preview-agent (scripts/build-whiteboard-editor.mjs)
/// The page agent (the IIFE the route injects), run in the preview's own content world.
let designPreviewAgentSource = #"""
"use strict";(()=>{var Tt=Object.defineProperty;var Mt=(t,e,n)=>e in t?Tt(t,e,{enumerable:!0,configurable:!0,writable:!0,value:n}):t[e]=n;var m=(t,e,n)=>Mt(t,typeof e!="symbol"?e+"":e,n);function O(t){return typeof t=="object"&&t!==null&&!Array.isArray(t)}var At=60,_t=40;function C(t){return typeof t=="number"&&Number.isFinite(t)?t:void 0}function F(t){return typeof t=="string"&&t.length>0?t:void 0}function Rt(t){if(!O(t))return null;let e=F(t.tag),n=C(t.nthOfType),i=C(t.ofType);if(!e||n===void 0||i===void 0)return null;let r=F(t.id);return{tag:e,nthOfType:n,ofType:i,...r?{id:r,idUnique:t.idUnique===!0}:{}}}function Te(t){let e=O(t)?t:{};return{x:C(e.x)??0,y:C(e.y)??0,width:C(e.width)??0,height:C(e.height)??0}}var Lt=40,It=120;function Nt(t){if(!O(t))return;let e={};for(let[n,i]of Object.entries(t)){if(Object.keys(e).length>=Lt)break;if(!/^-{0,2}[a-z][a-z0-9-]*$/.test(n)||typeof i!="string")continue;let r=i.replace(/\s+/g," ").trim();r&&(e[n]=de(r,It))}return Object.keys(e).length>0?e:void 0}function $(t,e={}){if(!O(t))return null;let n=F(t.tag);if(!n)return null;let i=Array.isArray(t.path)?t.path.map(Rt).filter(p=>p!==null):[],r={};if(O(t.attributes))for(let[p,f]of Object.entries(t.attributes))typeof f=="string"&&(r[p]=f);let o=Array.isArray(t.classes)?t.classes.filter(p=>typeof p=="string"&&p.length>0):[],s=Te(t.viewport),l=F(t.id),a=F(t.frameUrl),d=e.role?.trim(),c=e.name?.replace(/\s+/g," ").trim(),u=Nt(t.computedStyles);return{tag:n,...d?{role:d}:{},...c?{name:c}:{},...l?{id:l}:{},classes:o,attributes:r,text:typeof t.text=="string"?t.text:"",textTruncated:t.textTruncated===!0,html:typeof t.html=="string"?t.html:"",htmlTruncated:t.htmlTruncated===!0,...u?{computedStyles:u}:{},rect:Te(t.rect),viewport:{width:s.width,height:s.height},shadow:t.shadow===!0,...a?{frameUrl:a}:{},path:i.length>0?i:[{tag:n,nthOfType:1,ofType:1}]}}function Ot(t){let e="";for(let n=0;n<t.length;n+=1){let i=t.charAt(n),r=t.charCodeAt(n),o=r>=48&&r<=57&&(n===0||n===1&&t.charCodeAt(0)===45);r===0?e+="�":r>=1&&r<=31||r===127||o?e+=`\\${r.toString(16)} `:n===0&&r===45&&t.length===1?e+=`\\${i}`:r>=128||r===45||r===95||r>=48&&r<=57||r>=65&&r<=90||r>=97&&r<=122?e+=i:e+=`\\${i}`}return e}function M(t){let e=[];for(let n of t){if(n.id&&n.idUnique){e.unshift(`#${Ot(n.id)}`);break}if(e.unshift(n.ofType>1?`${n.tag}:nth-of-type(${n.nthOfType})`:n.tag),n.tag==="body")break}return e.join(" > ")}function Ct(t){return t.replace(/\s+/g," ").trim()}function de(t,e){let n=Array.from(t);return n.length>e?`${n.slice(0,e-1).join("").trimEnd()}…`:t}function $t(t){return Ct(t.name||t.text||t.attributes["aria-label"]||"")}function Ht(t){return de(t.replace(/[/\\:]+/g," ").replace(/\s+/g," ").trim(),At)}function Me(t){let e=$t(t);return Ht(e?`${t.tag} · ${de(e,_t)}`:t.id?`${t.tag}#${t.id}`:t.tag)}function Bt(t){let e=t.querySelector("[data-deck]");return e?[...e.children].filter(n=>n.hasAttribute("data-slide")):[]}function ue(t){let e=Bt(t),n=e.findIndex(i=>i.hasAttribute("data-current"));return n<0?null:{index:n,total:e.length}}function Kt(t,e){let n=t.command==="next"?e.index+1:t.command==="prev"?e.index-1:t.index;return Math.max(0,Math.min(e.total-1,n))}function Ae(t,e){let n=ue(t.document);if(!n)return;let i=Kt(e,n);i!==n.index&&(t.location.hash=`#${i+1}`)}function A(t){return typeof t=="object"&&t!==null&&!Array.isArray(t)?t:null}function T(t){return typeof t=="number"&&Number.isFinite(t)?t:null}function _e(t){let e=A(t),n=T(e?.x),i=T(e?.y);return n===null||i===null?null:{x:n,y:i}}function q(t){if(typeof t=="string")try{return A(JSON.parse(t))}catch{return null}return A(t)}var pe=2e4,Gt=200;function Re(t){if(!Array.isArray(t)||t.length===0||t.length>Gt)return null;let e=t.filter(n=>typeof n=="string");return e.length===t.length&&e.join("").length<=pe?e:null}var zt=200,Ft=80;function me(t){let e=q(t),n=T(e?.duration),i=T(e?.time);if(!e||n===null||n<=0||i===null)return null;let r=(Array.isArray(e.scenes)?e.scenes:[]).flatMap(o=>{let s=A(o),l=T(s?.at);return typeof s?.id=="string"&&s.id&&s.id.length<=Ft&&l!==null&&l>=0&&l<=n?[{id:s.id,at:l}]:[]});return r.sort((o,s)=>o.at-s.at),{duration:n,scenes:r.slice(0,zt),time:Math.min(n,Math.max(0,i)),playing:e.playing===!0}}var he=["color","background-color","font-family","font-size","font-weight","line-height","padding","margin","gap","border-radius","border","box-shadow","display","width","height"];var Le=["color","background-color","font-size","font-weight","line-height","letter-spacing","text-align","padding","margin","border-radius","gap","display","object-fit"];var Ie=/^data-(?!mokun)[a-z0-9-]{1,40}$/,Ne=new Set(["b","strong","i","em","u","s","small","mark","span","a","code","sup","sub","br"]);var J="mokunDesignPreview",ge="mokunDesignPreviewHost";function He(t){if(!(t.metaKey||t.ctrlKey)||t.altKey)return null;switch(t.key){case"+":case"=":return"in";case"-":case"_":return"out";case"0":return"reset";case"9":return"fit";default:return null}}function Be(t,e){if(t.altKey||(/^Mac/i.test(e)?!t.metaKey||t.ctrlKey:!t.ctrlKey||t.metaKey))return null;let i=t.key.toLowerCase();return i==="z"?t.shiftKey?"redo":"undo":i==="y"&&!t.shiftKey&&/^Win/i.test(e)?"redo":null}function j(t,e){let n=t.composedPath()[0];if(!(n instanceof Element))return!1;let i=n.closest(e);return i!==null&&(!(i instanceof HTMLElement)||i.contentEditable!=="false")}var W="input, textarea, select, [contenteditable]";function Ke(t){if(t.defaultPrevented||j(t,W))return!0;let e=t.composedPath()[0];return e instanceof Element&&e.closest('dialog[open], [role="dialog"], [role="alertdialog"]')!==null}function jt(t,e,n){if(t.isComposing||n)return null;let i=Be(t,e);return i&&!j(t,`${W}, [role="textbox"]`)?i:null}function Ge(t,e,n){return e==="none"||n||t.isComposing||t.repeat||t.ctrlKey||t.metaKey||t.altKey||t.shiftKey||t.key.length!==1||!new RegExp("^\\p{L}$","u").test(t.key)||j(t,W)?null:t.key.toLowerCase()}function ze(t,e,n){let i=He(t);if(i)return{type:"zoomKey",key:i};let r=jt(t,e,n);return r?{type:"historyKey",direction:r}:null}function Fe(t,e){let n=document.elementFromPoint(t,e),i=0,r=0;for(;n;){let s=n.shadowRoot;if(s){let l=s.elementFromPoint(t,e);if(l&&l!==n){n=l;continue}}if(n.localName==="iframe"||n.localName==="frame"){let l=null;try{l=n.contentDocument}catch{l=null}if(l){let a=n.getBoundingClientRect(),d=a.left+n.clientLeft,c=a.top+n.clientTop,u=l.elementFromPoint(t-d,e-c);if(u){t-=d,e-=c,i+=d,r+=c,n=u;continue}}}break}if(!n)return null;let o=n.getBoundingClientRect();return{el:n,left:o.left+i,top:o.top+r,width:o.width,height:o.height}}function Z(t,e,n,i){let r=Reflect.get(window,t);if(!r||!r.host.isConnected){let s=document.createElement("mokun-pick-overlay");s.setAttribute("aria-hidden","true"),s.style.cssText="position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;display:block";let l=s.attachShadow({mode:"closed"}),a=document.createElement("div");a.style.cssText="position:fixed;box-sizing:border-box;pointer-events:none;border:2px solid "+i.selection+";border-radius:2px;"+(n?"background:"+i.hoverFill:"background:transparent"),l.appendChild(a),document.documentElement.appendChild(s),r={host:s,box:a},Object.defineProperty(window,t,{value:r,configurable:!0,writable:!0})}let o=!!e&&e.width>0&&e.height>0;return r.box.style.display=o?"block":"none",!e||!o?!1:(r.box.style.left=e.left+"px",r.box.style.top=e.top+"px",r.box.style.width=e.width+"px",r.box.style.height=e.height+"px",!0)}function I(t){let e=Reflect.get(window,t);return e&&(e.host.remove(),Reflect.set(window,t,void 0)),!0}function H(t,e){let n=t&&t.nodeType===1?t:t?t.parentElement:null;if(!n)return null;let i=2e3,r=600,o=200,s=40,l=["type","name","href","src","alt","placeholder","title","aria-label","role","for","action","data-testid","data-test","data-test-id"],a=(y,h)=>{let v=typeof y=="string"?y:typeof y=="number"||typeof y=="boolean"?String(y):"";return v.length>h?v.slice(0,h):v},d={};for(let y of l){let h=n.getAttribute(y);h!=null&&h!==""&&(d[y]=a(h,o))}let c=n.innerText,p=(typeof c=="string"?c:n.textContent||"").replace(/\s+/g," ").trim(),f=n.outerHTML||"",g=n.ownerDocument&&n.ownerDocument.defaultView||window,w=n.getRootNode?n.getRootNode():n.ownerDocument,L=[],D=n;for(;D&&D.nodeType===1&&L.length<s;){let y=D.localName,h={tag:y,nthOfType:1,ofType:1};if(D.id){h.id=D.id;try{h.idUnique=w.querySelectorAll("#"+g.CSS.escape(D.id)).length===1}catch{h.idUnique=!1}}let v=D.parentElement;if(v){let b=0;for(let S=v.firstElementChild;S;S=S.nextElementSibling)S.localName===y&&(b++,S===D&&(h.nthOfType=b));h.ofType=b}if(L.push(h),h.idUnique||y==="body")break;D=v}let E=n.getBoundingClientRect(),x=!1;try{x=g.top!==g}catch{x=!0}let P={tag:n.localName,classes:Array.prototype.slice.call(n.classList||[],0,12),attributes:d,text:a(p,r),textTruncated:p.length>r,html:a(f,i),htmlTruncated:f.length>i,rect:{x:Math.round(E.left),y:Math.round(E.top),width:Math.round(E.width),height:Math.round(E.height)},viewport:{width:g.innerWidth,height:g.innerHeight},shadow:w!==n.ownerDocument,path:L};if(n.id&&(P.id=n.id),x&&(P.frameUrl=g.location.href),e&&e.length>0){let y=g.getComputedStyle(n),h={};for(let v of e){let b=y.getPropertyValue(v).trim();b===""||b==="none"||b==="normal"||b==="auto"||b==="0px"||b==="rgba(0, 0, 0, 0)"||b.startsWith("0px none")||(h[v]=b)}Object.keys(h).length>0&&(P.computedStyles=h)}return P}function B(t){let e={},n=(t.getAttribute("role")||"").trim().split(/\s+/)[0]||"";n&&n!=="generic"&&n!=="none"&&n!=="presentation"&&(e.role=n);let i="",r=(t.getAttribute("aria-labelledby")||"").trim();if(r){let s=t.ownerDocument;i=r.split(/\s+/).map(l=>{let a=s.getElementById(l);return a&&a.textContent||""}).join(" ")}i.trim()||(i=t.getAttribute("aria-label")||""),!i.trim()&&t.localName==="img"&&(i=t.getAttribute("alt")||""),i.trim()||(i=t.getAttribute("title")||"");let o=i.replace(/\s+/g," ").trim();return o&&(e.name=o),e}function k(t){let e=(n,i)=>{let r=null;try{r=n.querySelector(t)}catch{return null}if(r||i>8)return r;let o=n.querySelectorAll("*");for(let s=0;s<o.length;s++){let l=o[s],a=null;if(l.shadowRoot&&(a=e(l.shadowRoot,i+1)),!a&&(l.localName==="iframe"||l.localName==="frame")){let d=null;try{d=l.contentDocument}catch{d=null}d&&(a=e(d,i+1))}if(a)return a}return null};return e(document,0)}function Q(t){return Array.from(t.childNodes).filter(e=>e.nodeType===3&&(e.nodeValue??"").trim()!=="")}function je(t){return Array.from(t.children).every(e=>Ne.has(e.localName)&&je(e))}function fe(t){if(t.children.length===0||!je(t))return null;let e=Q(t);return e.length>0?e.map(n=>(n.nodeValue??"").trim()):null}function Wt(t,e){let n=null;try{n=t.querySelector(e)}catch{return null}return n instanceof HTMLElement?n.children.length>0?fe(n)?n:null:(n.textContent??"").trim()===""?null:n:null}var Xt=(t,e)=>t.length===e.length&&t.every((n,i)=>n===e[i]),ee=class{constructor(e,n,i){m(this,"doc",e);m(this,"report",n);m(this,"done",i);m(this,"edited",null);m(this,"wanted",null)}set(e,n,i){let r=this.wanted;if(this.wanted=null,e===null){this.end();return}this.edited?.selector!==e&&(this.end(),!this.arm(e))||(i!==void 0?this.showRuns(i):n!==void 0&&this.show(n),r===e&&this.type())}get active(){return this.edited?.typing===!0}armedAt(e){let n=this.edited;return n!==null&&!n.typing&&e.composedPath().includes(n.el)}type(e){let n=this.edited;if(!n||n.typing)return!1;n.typing=!0;let{el:i,runs:r}=n,o=i.textContent??"";!r&&o!==o.trim()&&(i.textContent=o.trim());for(let[s]of r?.children??[])s.setAttribute("contenteditable","false");return i.setAttribute("contenteditable","plaintext-only"),i.contentEditable!=="plaintext-only"&&i.setAttribute("contenteditable","true"),i.addEventListener("input",n.onInput),i.focus({preventScroll:!0}),(!e||!this.caretAt(i,e))&&this.caretToEnd(i),!0}typeWhenArmed(e){this.wanted=e}typeFromDoubleClick(e,n){if(this.armedAt(e))return this.type({x:e.clientX,y:e.clientY});let i=n?k(n):null;return!n||!i||!e.composedPath().includes(i)?!1:(this.typeWhenArmed(n),!0)}typeFromEnter(e){return e.key!=="Enter"||e.isComposing||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||j(e,W)||!this.type()?!1:(e.preventDefault(),e.stopImmediatePropagation(),!0)}owns(e){return this.active&&e.composedPath().includes(this.edited.el)}guardKey(e){!this.edited||!this.owns(e)||e.isComposing||e.key!=="Enter"&&e.key!=="Tab"||(e.preventDefault(),(e.key==="Tab"||!e.shiftKey)&&this.done(this.edited.selector))}arm(e){let n=Wt(this.doc,e);if(!n)return!1;let i=n.children.length>0,r=()=>{let s=(n.textContent??"").trim();i?this.report(e,s,Q(n).map(l=>(l.nodeValue??"").trim())):this.report(e,s)},o=n.textContent??"";return this.edited={el:n,selector:e,text:o,runs:i?{nodes:Q(n).map(s=>({node:s,data:s.data})),html:n.innerHTML,children:Array.from(n.children).filter(s=>s instanceof HTMLElement).map(s=>[s,s.getAttribute("contenteditable")])}:null,editable:n.getAttribute("contenteditable"),typing:!1,onInput:r},!0}show(e){let n=this.edited;!n||(n.el.textContent??"").trim()===e.trim()||(n.el.textContent=e,n.typing&&this.caretToEnd(n.el))}showRuns(e){let n=this.edited;if(!n)return;let{el:i}=n,r=Q(i);r.length===e.length&&(Xt(r.map(o=>(o.nodeValue??"").trim()),e.map(o=>o.trim()))||(r.forEach((o,s)=>{let l=o.data,a=/^\s*/.exec(l)[0],d=l.slice(l.trimEnd().length);o.data=a+e[s].trim()+d}),n.typing&&this.caretToEnd(i)))}end(){let e=this.edited;if(!e||(this.edited=null,!e.typing))return;let{el:n}=e;n.removeEventListener("input",e.onInput),e.runs&&this.settleRuns(n,e.runs),e.editable===null?n.removeAttribute("contenteditable"):n.setAttribute("contenteditable",e.editable),this.doc.activeElement===n&&n.blur()}settleRuns(e,n){if(!(n.nodes.every(({node:r})=>r.parentNode===e)&&n.children.every(([r])=>r.parentNode===e))){e.innerHTML=n.html;return}for(let[r,o]of n.children)o===null?r.removeAttribute("contenteditable"):r.setAttribute("contenteditable",o)}caretAt(e,n){let i=this.doc.caretRangeFromPoint?.(n.x,n.y),r=this.doc.getSelection();return!i||!r||!e.contains(i.startContainer)?!1:(r.removeAllRanges(),r.addRange(i),!0)}caretToEnd(e){let n=this.doc.getSelection();if(!n)return;let i=this.doc.createRange();i.selectNodeContents(e),i.collapse(!1),n.removeAllRanges(),n.addRange(i)}};function We(t,e){let n="__mokunPaneMarkers",i=JSON.stringify(t),r=Reflect.get(window,n);if(r&&r.sig===i&&document.getElementById("mokun-pane-markers"))return t.length;r&&r.stop();let o=document.getElementById("mokun-pane-markers");if(o&&o.remove(),!t.length||!document.documentElement)return Reflect.set(window,n,void 0),0;let s=document.createElement("div");s.id="mokun-pane-markers",s.setAttribute("aria-hidden","true"),s.style.cssText="position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:strict;";let l=s.attachShadow({mode:"open"}),a=document.createElement("style");a.textContent=".m{position:fixed;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:"+e.pin+";color:"+e.pinInk+";font:600 11px/20px -apple-system,system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px "+e.pinInk+",0 2px 6px "+e.pinShadow+";}.o{position:fixed;border:2px solid "+e.pinOutline+";border-radius:4px;box-sizing:border-box;}",l.appendChild(a);let d=t.map(E=>{let x=document.createElement("div");x.className="o";let P=document.createElement("div");return P.className="m",P.textContent=String(E.n),P.title=E.label||"",l.append(x,P),{marker:E,outline:x,badge:P}});document.documentElement.appendChild(s);let c=new Map,u=(E,x,P)=>{let y=null;try{y=E.querySelector(x)}catch{return null}if(y||P>8)return y;let h=E.querySelectorAll("*");for(let v=0;v<h.length;v++){let b=h[v];if(b===s)continue;let S=null;if(b.shadowRoot&&(S=u(b.shadowRoot,x,P+1)),!S&&(b.localName==="iframe"||b.localName==="frame")){let Y=null;try{Y=b.contentDocument}catch{Y=null}Y&&(S=u(Y,x,P+1))}if(S)return S}return null},p=E=>{if(c.has(E))return c.get(E)??null;let x=u(document,E,0);return c.set(E,x),x},f=()=>{for(let{marker:E,outline:x,badge:P}of d){let y=p(E.selector),h=y?y.getBoundingClientRect():null,v=!!h&&h.width+h.height>0;x.style.display=P.style.display=v?"":"none",!(!h||!v)&&(Object.assign(x.style,{left:h.left+"px",top:h.top+"px",width:h.width+"px",height:h.height+"px"}),Object.assign(P.style,{left:Math.max(0,h.right-10)+"px",top:Math.max(0,h.top-10)+"px"}))}},g=0,w=()=>{g||(g=requestAnimationFrame(()=>{g=0,f()}))};addEventListener("scroll",w,!0),addEventListener("resize",w);let L=new MutationObserver(()=>{c.clear(),w()});return L.observe(document.documentElement,{subtree:!0,childList:!0,attributes:!0,characterData:!0}),f(),Reflect.set(window,n,{sig:i,stop:()=>{L.disconnect(),removeEventListener("scroll",w,!0),removeEventListener("resize",w),g&&cancelAnimationFrame(g)}}),d.length}function Xe(t){let e="mokun-design-edits-preview",n=document.getElementById(e);return t==null?(n&&n.remove(),!0):(n||(n=document.createElement("style"),n.id=e,(document.head||document.documentElement).appendChild(n)),n.textContent=t,!0)}function Ve(t){let e="__mokunPreviewAttributes",n=document.documentElement;if(!n)return!1;let i=Reflect.get(window,e)??{},r=t||{};for(let o of Object.keys(i)){if(o in r)continue;let s=i[o];s==null?n.removeAttribute(o):n.setAttribute(o,s),delete i[o]}for(let o of Object.keys(r)){if(!/^data-[a-z0-9-]+$/.test(o))continue;o in i||(i[o]=n.getAttribute(o));let s=r[o];s==null?n.removeAttribute(o):n.setAttribute(o,s)}return Reflect.set(window,e,i),!0}function Ue(t,e){let n=null;try{n=document.querySelector(t)}catch{return null}if(!n)return null;let i=getComputedStyle(n),r={};for(let s of e)r[s]=i.getPropertyValue(s).trim();let o=(n.textContent||"").trim();return n.children.length===0&&o.length>0?{text:o,style:r}:{style:r}}var Vt=new Set(["img","svg","video","audio","canvas","picture","iframe","object","embed","input","textarea","select","button","hr","progress","meter"]);function qe(t){let e=[];for(let r=t;r;r=r.parentElement)e.push(r);let n=t.ownerDocument,i=e.map(()=>!1);for(let r=e.length-1;r>=0;r--){let o=e[r],s=e[r+1];i[r]=Ut(o,n)||s!==void 0&&i[r+1]&&Yt(o,s)}for(let r=0;r<e.length;r++){if(i[r])return null;if(qt(e[r]))return e[r]}return t}function Ut(t,e){return t===e.documentElement||t===e.body||t.hasAttribute("data-deck")||t.hasAttribute("data-slide")}function Yt(t,e){let n=t.getBoundingClientRect(),i=e.getBoundingClientRect();return Math.abs(n.left-i.left)<=1&&Math.abs(n.top-i.top)<=1&&Math.abs(n.right-i.right)<=1&&Math.abs(n.bottom-i.bottom)<=1}function qt(t){if(Vt.has(t.localName))return!0;for(let n of t.childNodes)if(n.nodeType===3&&/\S/.test(n.textContent??""))return!0;let e=t.ownerDocument.defaultView?.getComputedStyle(t);return!e||Jt(e)}function Jt(t){return t.backgroundImage!=="none"||t.boxShadow!=="none"||Ye(t.backgroundColor)?!0:["Top","Right","Bottom","Left"].some(e=>parseFloat(t[`border${e}Width`])>0&&t[`border${e}Style`]!=="none"&&Ye(t[`border${e}Color`]))}function Ye(t){if(t==="transparent"||t==="")return!1;let e=/\(([^)]*)\)/.exec(t)?.[1]?.split(/[\s,/]+/).filter(Boolean)??[];return e.length<4||parseFloat(e[3])!==0}function Zt(t){if(!t)return null;if(t.localName==="img")return t;if(t.localName!=="picture")return null;let e=Array.from(t.children).filter(n=>n.localName==="img");return e.length===1?e[0]:null}function Je(t,e){let n=t.getAttribute("alt");return{selector:e,src:t.getAttribute("src")??"",...t.currentSrc?{currentSrc:t.currentSrc}:{},...n!==null?{alt:n}:{},objectFit:getComputedStyle(t).objectFit||"fill",srcset:t.hasAttribute("srcset")||t.parentElement?.localName==="picture",inPicture:t.parentElement?.localName==="picture"}}function Ze(t){let e=k(t),n=Zt(e);if(!n)return{};if(n===e)return{image:Je(n,t)};let i=$(H(n),B(n));return i?{image:Je(n,M(i.path))}:{}}function ye(t,e,n){let i=Fe(t,e);if(!i||!n)return i;let r=qe(i.el);if(!r||r===i.el)return r?i:null;let o=i.el.getBoundingClientRect(),s=r.getBoundingClientRect();return{el:r,left:s.left+i.left-o.left,top:s.top+i.top-o.top,width:s.width,height:s.height}}function be(t){return $(H(t,he),B(t))}function Qe(t,e,n){let i=t.ownerDocument!==n;return e.shadow?"shadow":i?"frame":null}function et(t){return t.flatMap(e=>{let n=k(e),i=n?be(n):null;return i?[{selector:M(i.path),element:i}]:[]})}function tt(t,e){return t.includes(e)?t.filter(n=>n!==e):t.length<12?[...t,e]:[...t]}function Qt(t){let e=Ue(t,Le),n=e&&e.text===void 0?k(t):null,i=n?fe(n):null,r=e&&i?{...e,runs:i}:e;return{...r?{style:r}:{},...Ze(t)}}function nt(t,e,n,i){return{type:"picked",purpose:t,element:e.element,selector:e.selector,label:Me(e.element),...t==="edit"?Qt(e.selector):{},collecting:i,elements:(n.length>0?n:[e]).map(r=>r.element)}}var K=(t,e)=>`rgba(${t[0]},${t[1]},${t[2]},${e})`,_=t=>`rgb(${t[0]},${t[1]},${t[2]})`,te=[37,99,235],Ee=[234,88,12],en=[22,163,74],it=[255,255,255],we=[0,0,0],tn=[24,24,27],nn=.16,rn=.1,on=.55,sn=.18,ln=.2,an=.3,X={selection:_(te),hoverFill:K(te,nn),pin:_(Ee),pinOutline:K(Ee,on),pinInk:_(it),pinShadow:K(we,an)},G={selection:_(te),margin:_(Ee),padding:_(en),tooltip:_(tn),face:_(it),rim:K(we,sn),shadow:K(we,ln),ghostFill:K(te,rn)};var rt="__mokunSelectionOverlay",ot=t=>t===0?rt:`${rt}${t}`,ne=class{constructor(e,n,i){m(this,"win",e);m(this,"send",n);m(this,"beforePlace",i);m(this,"selectors",[]);m(this,"outlined",0);m(this,"frame",0);m(this,"reported","")}forgetReport(){this.reported=""}schedulePlace(){this.selectors.length===0||this.frame||(this.frame=this.win.requestAnimationFrame(()=>{this.frame=0,this.place()}))}place(){this.beforePlace();let e={width:this.win.innerWidth,height:this.win.innerHeight},n=this.selectors.map(s=>{let l=k(s);return l?l.getBoundingClientRect():null});n.forEach((s,l)=>Z(ot(l),s?{left:s.left,top:s.top,width:s.width,height:s.height}:null,!1,X));for(let s=n.length;s<this.outlined;s++)I(ot(s));this.outlined=n.length;let i=n[0]??null;if(n.length===0&&this.reported==="")return;let r=i?{x:Math.round(i.left),y:Math.round(i.top),width:Math.round(i.width),height:Math.round(i.height)}:null,o=JSON.stringify([r,e]);o!==this.reported&&(this.reported=o,this.send({type:"selectionRect",rect:r,viewport:e}))}};var ie=(t,e,n,i)=>({x:t-n/2,y:e-i/2,w:n,h:i});function at(t,e){let n=t.left+t.width,i=t.top+t.height,r=t.left+t.width/2,o=t.top+t.height/2,s=[];e.resize&&s.push({id:"resize:se",...ie(n,i,10,10),shape:"square"},{id:"resize:e",...ie(n,o,8,8),shape:"square"},{id:"resize:s",...ie(r,i,8,8),shape:"square"});let l=(c,u,p)=>{let f=c==="left"||c==="right";return ie(u,p,f?6:18,f?18:6)},a=(c,u)=>{let p=c==="margin"?14:-14;return u==="top"?[r,t.top-p]:u==="bottom"?[r,i+p]:u==="left"?[t.left-p,o]:[n+p,o]},d=Math.min(t.width,t.height)>=40?["margin","padding"]:["margin"];for(let c of d)for(let u of["top","right","bottom","left"]){let[p,f]=a(c,u);s.push({id:`${c}:${u}`,...l(u,p,f),shape:"pill"})}return s.map(c=>({...c,hit:!0}))}function ct(t,e,n){return t.find(i=>i.hit&&e>=i.x-3&&e<=i.x+i.w+3&&n>=i.y-3&&n<=i.y+i.h+3)??null}var dt=(t,e,n)=>e>=t.left&&e<=t.left+t.width&&n>=t.top&&n<=t.top+t.height;function ut(t){if(t.length===0)return null;let e=Math.min(...t.map(o=>o.left)),n=Math.min(...t.map(o=>o.top)),i=Math.max(...t.map(o=>o.left+o.width)),r=Math.max(...t.map(o=>o.top+o.height));return{left:e,top:n,width:i-e,height:r-n}}var z=24,xe=2,re=[["x","start"],["x","center"],["x","end"],["y","start"],["y","center"],["y","end"],["x","distribute"],["y","distribute"]];function pt(t,e){let n=re.length*(z+xe)-xe,i=Math.min(Math.max(4,t.left+t.width/2-n/2),Math.max(4,e.width-n-4)),r=t.top-z-8,o=r>=4?r:Math.min(t.top+t.height+8,e.height-z-4);return re.map(([s,l],a)=>({id:`align:${s}:${l}`,x:i+a*(z+xe),y:o,w:z,h:z,shape:"button",hit:!0}))}function mt(t,e,n,i,r){let o=e==="top"?-r:e==="bottom"?r:e==="left"?-i:i,s=Math.round(n+(t==="margin"?o:-o));return t==="padding"?Math.max(0,s):s}var st=8;function ht(t,e,n,i){return{width:t==="s"?null:Math.max(st,Math.round(e.width+n)),height:t==="e"?null:Math.max(st,Math.round(e.height+i))}}var lt=(t,e,n)=>{let i=Math.max(t.left-e,0,e-(t.left+t.width)),r=Math.max(t.top-n,0,n-(t.top+t.height));return Math.hypot(i,r)};function Pe(t,e){return Math.min(t.top+t.height,e.top+e.height)-Math.max(t.top,e.top)>=Math.min(t.height,e.height)/2}function gt(t,e,n,i){let r=t.find(p=>p.index===e)?.box,o=t.filter(p=>p.index!==e);if(!r||o.length===0)return null;let s=o.reduce((p,f)=>lt(f.box,n,i)<lt(p.box,n,i)?f:p),l=s.box,a=Pe(l,r)?n<l.left+l.width/2?"before":"after":i<l.top+l.height/2?"before":"after",d=t.map(p=>p.index),c=d.indexOf(s.index);return(a==="before"?d[c-1]===e:d[c+1]===e)?null:{index:s.index,position:a}}function ft(t,e,n){let i=e.position==="before";if(n)return{id:"drop",x:i?t.left-2:t.left+t.width+1,y:t.top,w:3,h:t.height,shape:"line"};let r=i?t.top-2:t.top+t.height+1;return{id:"drop",x:t.left,y:r,w:t.width,h:3,shape:"line"}}var R=t=>{let e=t.getBoundingClientRect();return{left:e.left,top:e.top,width:e.width,height:e.height}};function yt(t,e,n,i,r){let o={...n,dx:0,dy:0,preview:r},{el:s,selector:l}=i,[a,d=""]=e.split(":"),c=t.getComputedStyle(s),u=g=>Number.parseFloat(c.getPropertyValue(g))||0;if(a==="align")return{...o,kind:"button",id:e};if(a==="margin"||a==="padding"){let g=d,w=u(`${a}-${g}`);return{...o,kind:"spacing",selector:l,spacing:a,side:g,start:w,value:w}}if(a==="resize"){let g=c.boxSizing==="content-box",w={x:g?u("padding-left")+u("padding-right")+u("border-left-width")+u("border-right-width"):0,y:g?u("padding-top")+u("padding-bottom")+u("border-top-width")+u("border-bottom-width"):0};return{...o,kind:"resize",selector:l,handle:d,start:R(s),extra:w,width:null,height:null}}let p=Array.from(s.parentElement?.children??[]),f=p.indexOf(s);return{...o,kind:"move",el:s,index:f,siblings:p.map((g,w)=>({index:w,box:R(g)})).filter(g=>g.box.width>0&&g.box.height>0||g.index===f),box:R(s),started:!1,drop:null}}function bt(t,e){if(t.dx=e.x-t.x,t.dy=e.y-t.y,t.kind==="move")t.started||(t.started=Math.hypot(t.dx,t.dy)>=4),t.drop=t.started?gt(t.siblings,t.index,e.x,e.y):null;else{if(t.kind==="spacing")return t.value=mt(t.spacing,t.side,t.start,t.dx,t.dy),{[`${t.spacing}-${t.side}`]:`${t.value}px`};if(t.kind==="resize"){let n=ht(t.handle,t.start,t.dx,t.dy);return t.width=n.width,t.height=n.height,{...n.width!==null?{width:`${Math.max(0,n.width-t.extra.x)}px`}:{},...n.height!==null?{height:`${Math.max(0,n.height-t.extra.y)}px`}:{}}}}return null}function Et(t){let e=(n,i)=>`${Math.max(0,n-i)}px`;return{...t.width!==null&&t.width!==Math.round(t.start.width)?{width:e(t.width,t.extra.x)}:{},...t.height!==null&&t.height!==Math.round(t.start.height)?{height:e(t.height,t.extra.y)}:{}}}function wt(t,e){if((t.kind==="spacing"||t.kind==="resize")&&e){let o=(s,l,a)=>[{id:"badge",x:s,y:l,w:0,h:0,shape:"badge",text:a}];return t.kind==="spacing"?o(e.left+e.width/2+10,e.top-26,`${t.value}`):o(e.left+e.width+10,e.top+e.height+10,`${Math.round(e.width)} × ${Math.round(e.height)}`)}if(t.kind!=="move"||!t.started)return[];let{box:n}=t,i=[{id:"ghost",x:n.left+t.dx,y:n.top+t.dy,w:n.width,h:n.height,shape:"ghost"}],r=t.drop&&t.siblings.find(o=>o.index===t.drop.index);return r&&t.drop&&i.push(ft(r.box,t.drop,Pe(r.box,n))),i}var ve="__mokunDirectEditOverlay",{selection:oe,margin:dn,padding:un,face:Se}=G,pn={"x:start":"2,2,1.5,12 4,4,9,3 4,9,5,3","x:center":"7.25,2,1.5,12 3,4,10,3 5,9,6,3","x:end":"12.5,2,1.5,12 3,4,9,3 7,9,5,3","y:start":"2,2,12,1.5 4,4,3,9 9,4,3,5","y:center":"2,7.25,12,1.5 4,3,3,10 9,5,3,6","y:end":"2,12.5,12,1.5 4,3,3,9 9,7,3,5","x:distribute":"2,2,1.5,12 12.5,2,1.5,12 6.5,4,3,8","y:distribute":"2,2,12,1.5 2,12.5,12,1.5 4,6.5,8,3"},mn=(t,e)=>`<svg viewBox="0 0 16 16" width="16" height="16" fill="${oe}">${(pn[`${t}:${e}`]??"").split(" ").map(n=>{let[i,r,o,s]=n.split(",");return`<rect x="${i}" y="${r}" width="${o}" height="${s}" rx=".5"/>`}).join("")}</svg>`;function hn(t){let e=`position:fixed;box-sizing:border-box;left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;`;switch(t.shape){case"square":return`${e}background:${Se};border:1.5px solid ${oe};border-radius:2px;`;case"pill":return`${e}background:${t.id.startsWith("margin")?dn:un};border-radius:3px;`;case"button":return`${e}display:flex;align-items:center;justify-content:center;background:${Se};border:1px solid ${G.rim};border-radius:5px;box-shadow:0 1px 3px ${G.shadow};`;case"line":return`${e}background:${oe};border-radius:2px;`;case"ghost":return`${e}border:1.5px dashed ${oe};background:${G.ghostFill};border-radius:3px;`;case"badge":return`${e}width:auto;height:auto;padding:1px 6px;background:${G.tooltip};color:${Se};border-radius:4px;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;`}}function gn(t){let e=re.find(([n,i])=>t.id===`align:${n}:${i}`);return e?mn(e[0],e[1]):""}function ke(t,e){let n=t.defaultView;if(!n)return;let i=Reflect.get(n,ve);if(e.length===0){i&&i.host.remove(),Reflect.set(n,ve,void 0);return}if(!i||!i.host.isConnected){let o=t.createElement("mokun-direct-overlay");o.setAttribute("aria-hidden","true"),o.style.cssText="position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;display:block",i={host:o,root:o.attachShadow({mode:"closed"})},t.documentElement.appendChild(o),Reflect.set(n,ve,i)}let r=e.map(o=>{let s=t.createElement("div");return s.style.cssText=`${hn(o)}pointer-events:none;`,o.shape==="badge"&&(s.textContent=o.text??""),o.shape==="button"&&(s.innerHTML=gn(o)),s});i.root.replaceChildren(...r)}var xt="mokun-direct-edit-preview",Pt=t=>new Map([...t].map(([e,n])=>[e,{...n}]));function se(t,e){let n=t.getElementById(xt);if(e.size===0){n?.remove();return}n||(n=t.createElement("style"),n.id=xt,(t.head||t.documentElement).appendChild(n)),n.textContent=[...e].map(([i,r])=>`${i} { ${Object.entries(r).map(([o,s])=>`${o}: ${s} !important;`).join(" ")} }`).join(" ")}var fn={"resize:e":"ew-resize","resize:s":"ns-resize","resize:se":"nwse-resize","margin:left":"ew-resize","margin:right":"ew-resize","padding:left":"ew-resize","padding:right":"ew-resize","margin:top":"ns-resize","margin:bottom":"ns-resize","padding:top":"ns-resize","padding:bottom":"ns-resize",move:"grab"};function De(t){let e=H(t),n=e?$(e,B(t)):null;return n?M(n.path):""}function V(t){t.preventDefault(),t.stopImmediatePropagation()}var le=class{constructor(e,n){m(this,"win",e);m(this,"host",n);m(this,"enabled",!1);m(this,"drag",null);m(this,"preview",new Map);m(this,"cursor",!1);m(this,"swallowClick",!1)}setEnabled(e){this.enabled=e,e||this.cancel(),this.refresh()}clearPreview(){this.preview=new Map,se(this.win.document,this.preview)}start(){for(let e of["pointermove","mousemove"])this.win.addEventListener(e,n=>this.onMove(n),!0);this.win.addEventListener("pointercancel",()=>this.cancel(),!0),this.win.addEventListener("blur",()=>this.cancel())}get active(){return this.enabled&&!this.host.picking()&&!this.host.editingText()&&this.host.selections().length>0}targets(){let e=this.win.document,n=this.host.selections().map(r=>k(r));return n.every(r=>r instanceof this.win.HTMLElement&&r.ownerDocument===e&&r.getRootNode()===e)?n:[]}parts(){let e=this.targets(),n=e[0];if(!n)return[];if(e.length===1){let o=this.win.getComputedStyle(n).display;return at(R(n),{resize:o!=="inline"&&o!=="contents"})}let i=n.parentElement;if(!i||e.some(o=>o.parentElement!==i))return[];let r={width:this.win.innerWidth,height:this.win.innerHeight};return pt(ut(e.map(R)),r)}hit(e,n){let i=ct(this.parts(),e,n);if(i)return i.id;let r=this.targets();return r.length===1&&dt(R(r[0]),e,n)?"move":null}press(e){if(!e.isTrusted||e.button!==0)return!1;if(e.type==="click"&&this.swallowClick)return this.swallowClick=!1,V(e),!0;if(e.type==="pointerdown"&&(this.swallowClick=!1),e.type==="pointerup")return this.drag?(V(e),this.finish(e.clientX,e.clientY),!0):!1;if(e.type!=="pointerdown"||!this.active)return!1;let n=this.hit(e.clientX,e.clientY),i=this.targets()[0];if(!n||!i)return!1;let r={el:i,selector:this.host.selections()[0]},o={x:e.clientX,y:e.clientY};return this.drag=yt(this.win,n,o,r,Pt(this.preview)),this.host.gestureStarted(),V(e),!0}key(e){return!this.drag||e.key!=="Escape"?!1:(V(e),this.cancel(),!0)}onMove(e){if(!e.isTrusted)return;let n=this.drag;if(!n){e.type==="pointermove"&&this.hover(e.clientX,e.clientY);return}if(V(e),e.type!=="pointermove")return;if(e.buttons===0)return this.cancel();let i=bt(n,{x:e.clientX,y:e.clientY});i&&"selector"in n&&(this.preview.set(n.selector,{...this.preview.get(n.selector),...i}),se(this.win.document,this.preview)),this.refresh()}finish(e,n){let i=this.drag;if(this.drag=null,!!i){if(this.swallowClick=i.kind==="move"?i.started:i.kind!=="button"&&(i.dx!==0||i.dy!==0),i.kind==="button")this.hit(e,n)===i.id&&this.sendAlign(i.id);else if(i.kind==="move")i.drop&&this.commitMove(i.el,i.drop);else if(i.kind==="spacing")if(i.value===i.start)this.restore(i.preview);else{let r={[i.side]:`${i.value}px`};this.sendEdit({kind:"spacing",selector:i.selector,[i.spacing]:r})}else{let r=Et(i);Object.keys(r).length===0?this.restore(i.preview):this.sendEdit({kind:"resize",selector:i.selector,...r})}this.refresh()}}sendEdit(e,n){this.host.send({type:"directEdit",edit:e,...n?{selection:n}:{}})}commitMove(e,n){let i=e.parentElement?.children[n.index];if(!i)return;let r=De(e),o=De(i);n.position==="before"?i.before(e):i.after(e);let s=De(e);this.host.reselect([s]),this.sendEdit({kind:"reorder",selector:r,relativeTo:o,position:n.position},[s])}sendAlign(e){let n=this.targets()[0]?.parentElement,[,i,r]=e.split(":");if(!n)return;let{display:o,flexDirection:s}=this.win.getComputedStyle(n);this.sendEdit({kind:"align",selectors:this.host.selections(),axis:i,mode:r,container:{display:o,...o.includes("flex")?{direction:s}:{}}})}cancel(){let e=this.drag;this.drag=null,e&&this.restore(e.preview),this.refresh()}restore(e){this.preview=e,se(this.win.document,this.preview)}hover(e,n){let i=this.win.document.documentElement,r=this.active?fn[this.hit(e,n)??""]:void 0;r?(i.style.setProperty("cursor",r,"important"),this.cursor=!0):this.cursor&&(i.style.removeProperty("cursor"),this.cursor=!1)}refresh(){if(!this.active&&!this.drag)return ke(this.win.document,[]);let e=this.drag,n=this.targets()[0],i=e?wt(e,n?R(n):null):[];ke(this.win.document,this.parts().concat(i))}};var yn=250,bn=100,N={stateAttribute:"data-mokun-motion-state",stateEvent:"mokun-motion-state",commandAttribute:"data-mokun-motion-command",commandEvent:"mokun-motion-command",playingReportMs:yn,pollMs:bn};function En(t,e){let n=t.document,i=n.documentElement,r="",o=-1,s=-1e9,l=()=>{let d=t.__mokunMotion,c=d&&d.timeline;if(!d||!c||!(d.duration>0))return null;let u=t.anime&&t.anime.engine,p=u&&u.timeUnit==="s"?1:1e3,f=typeof c.iterationCurrentTime=="number"?c.iterationCurrentTime:c.currentTime,g=Number(f)/p,w=Math.min(d.duration,Math.max(0,Number.isFinite(g)?g:0));return{duration:d.duration,scenes:d.scenes(),time:Math.round(w*1e3)/1e3,playing:c.paused===!1&&c.completed!==!0}},a=d=>{let c=l();if(!c)return;let u=JSON.stringify([c.duration,c.scenes,c.playing]),p=u!==r,f=t.performance.now();!d&&!p&&(c.time===o||c.playing&&f-s<e.playingReportMs)||(r=u,o=c.time,s=f,i.setAttribute(e.stateAttribute,JSON.stringify(c)),n.dispatchEvent(new t.Event(e.stateEvent)))};n.addEventListener(e.commandEvent,()=>{let d=t.__mokunMotion;if(!d)return;let[c,u]=String(i.getAttribute(e.commandAttribute)).split(":");if(c==="seek"&&Number.isFinite(Number(u)))d.seek(Number(u));else if(c==="play"){let p=l();p&&p.time>=p.duration-.001&&d.seek(0),d.timeline.play()}else c==="pause"&&d.timeline.pause();a(!0)}),t.setInterval(()=>a(!1),e.pollMs),a(!0)}function wn(t){return t.command==="seek"?`seek:${t.time}`:t.command}var ae=class{constructor(e,n){m(this,"win",e);m(this,"send",n);m(this,"bridged",!1);m(this,"last","")}watch(){let{document:e}=this.win,n=e.documentElement;if(this.bridged||!n||!n.hasAttribute("data-duration"))return;this.bridged=!0,e.addEventListener(N.stateEvent,()=>this.report());let i=e.createElement("script");i.textContent=`(${En.toString()})(window, ${JSON.stringify(N)});`,(e.head??n).appendChild(i),i.remove()}go(e){let{document:n}=this.win;this.bridged&&(n.documentElement.setAttribute(N.commandAttribute,wn(e)),n.dispatchEvent(new Event(N.commandEvent)))}report(){let e=this.win.document.documentElement.getAttribute(N.stateAttribute);if(!e||e===this.last)return;this.last=e;let n=me(e);n&&this.send(n)}};function xn(t){if(!t)return"none";let e=t.scrollHeight-t.clientHeight;return e>0&&t.scrollTop*2>e?"auto":"none"}function vt(t){let e=t.document;if(typeof CSSStyleSheet!="function"||!e.adoptedStyleSheets)return;let n=new CSSStyleSheet,i=null,r=()=>{let o=xn(e.scrollingElement);o!==i&&(i=o,n.replaceSync(`html, body { overscroll-behavior-x: none !important; overscroll-behavior-y: ${o} !important; }`))};r(),e.adoptedStyleSheets=[...e.adoptedStyleSheets,n],t.addEventListener("scroll",r,{passive:!0}),t.addEventListener("resize",r,{passive:!0})}var Pn=new Set(["SCRIPT","STYLE","LINK","META","TEMPLATE","NOSCRIPT","BR","TITLE","HEAD"]),vn=200;async function St(t){await new Promise(o=>{let s=t.setTimeout(o,vn);t.requestAnimationFrame(()=>t.requestAnimationFrame(()=>{t.clearTimeout(s),o()}))});let e=t.document,n=e.body;if(!n)return{state:e.readyState,visible:0,text:0};let i=0,r=n.querySelectorAll("*");for(let o=0;o<r.length&&o<2e3&&i<3;o+=1){let s=r[o];if(Pn.has(s.tagName))continue;let l=s.getBoundingClientRect();if(l.width<1||l.height<1)continue;let a=t.getComputedStyle(s);a.display==="none"||a.visibility==="hidden"||Number(a.opacity)===0||(i+=1)}return{state:e.readyState,visible:i,text:(n.innerText||"").trim().length}}var Sn=["none","reference","edit","comment"];function kn(t){if(!Array.isArray(t.markers))return null;let e=[];for(let n of t.markers){let i=A(n),r=T(i?.n);!i||r===null||typeof i.selector!="string"||!i.selector||e.push({n:r,selector:i.selector,...typeof i.label=="string"?{label:i.label}:{}})}return{type:"setMarkers",markers:e}}function Dn(t){if(typeof t.selector!="string"||!t.selector)return{type:"setTextEditing",selector:null};let e=Re(t.runs);return t.runs!==void 0&&!e?null:e?{type:"setTextEditing",selector:t.selector,runs:e}:t.text===void 0||t.text===null?{type:"setTextEditing",selector:t.selector}:typeof t.text=="string"&&t.text.length<=pe?{type:"setTextEditing",selector:t.selector,text:t.text}:null}function kt(t){let e=q(t);if(!e)return null;switch(e.type){case"setMode":return Sn.includes(e.mode)?{type:"setMode",mode:e.mode,...e.mode==="edit"&&e.sticky===!0?{sticky:!0}:{}}:null;case"setMarkers":return kn(e);case"setSelection":return typeof e.selector=="string"&&e.selector?{type:"setSelection",selector:e.selector}:{type:"setSelection",selector:null};case"setPreviewStyles":return{type:"setPreviewStyles",css:typeof e.css=="string"?e.css:null};case"setPreviewAttributes":return{type:"setPreviewAttributes",attributes:Tn(e.attributes)};case"scrollTo":{let n=_e(e);return n?{type:"scrollTo",...n}:null}case"deckGo":{if(e.command==="next"||e.command==="prev")return{type:"deckGo",command:e.command};let n=T(e.index);return e.command==="goto"&&n!==null&&Number.isInteger(n)&&n>=0?{type:"deckGo",command:"goto",index:n}:null}case"motionGo":{if(e.command==="play"||e.command==="pause")return{type:"motionGo",command:e.command};let n=T(e.time);return e.command==="seek"&&n!==null&&n>=0?{type:"motionGo",command:"seek",time:n}:null}case"setTextEditing":return Dn(e);case"setDirectEdit":return{type:"setDirectEdit",enabled:e.enabled===!0};case"pointerLeft":return{type:"pointerLeft"};case"probePaint":return{type:"probePaint"};default:return null}}function Tn(t){let e=A(t);if(!e)return null;let n={};for(let[i,r]of Object.entries(e))Ie.test(i)&&(r===null||typeof r=="string"&&r.length<=80)&&(n[i]=r);return n}var U="__mokunPickOverlay",Mn=100;var ce=class{constructor(e,n){m(this,"win",e);m(this,"send",n);m(this,"mode","none");m(this,"sticky",!1);m(this,"scrollTimer",0);m(this,"deckSig","");m(this,"isReady",!1);m(this,"observer");m(this,"text");m(this,"motion");m(this,"direct");m(this,"selection");this.observer=new MutationObserver(i=>{i.some(o=>!(o.type==="attributes"&&o.attributeName===N.stateAttribute))&&(this.selection.schedulePlace(),this.motion.watch())}),this.motion=new ae(e,i=>n({type:"motion",...i})),this.text=new ee(e.document,(i,r,o)=>n({type:"textEdited",selector:i,text:r,...o?{runs:o}:{}}),i=>n({type:"textDone",selector:i})),this.selection=new ne(e,n,()=>this.direct.refresh()),this.direct=new le(e,{picking:()=>this.mode!=="none"&&!this.sticky,gestureStarted:()=>I(U),selections:()=>this.selection.selectors,editingText:()=>this.text.active,reselect:i=>{this.selection.selectors=i,this.selection.place()},send:n})}get held(){return this.mode!=="none"||this.selection.selectors.length>0}get keysHeld(){return this.selection.selectors.length>0||this.text.active?!0:this.mode!=="none"&&!this.sticky}start(){let{win:e}=this;vt(e),this.direct.start(),e.addEventListener("scroll",()=>this.onScroll(),{passive:!0}),e.addEventListener("resize",()=>this.selection.schedulePlace()),e.addEventListener("mousemove",i=>this.onMove(i),!0),e.addEventListener("mouseout",i=>{i.isTrusted&&i.relatedTarget===null&&I(U)});for(let i of["pointerdown","mousedown","pointerup","mouseup","click","dblclick"])e.addEventListener(i,r=>this.onPress(r),!0);for(let i of["touchstart","touchend"])e.addEventListener(i,r=>this.holdFromPage(r),!0);e.addEventListener("keydown",i=>this.onKey(i),!0);for(let i of["keyup","keypress"])e.addEventListener(i,r=>this.holdFromPage(r),!0);e.addEventListener("keydown",i=>this.onPageEscape(i)),e.document.addEventListener("slidechange",()=>this.reportDeck(),!0),e.addEventListener("message",i=>{if(i.source!==e.parent||e.parent===e)return;let r=i.data;r&&typeof r=="object"&&ge in r&&this.receive(r[ge])});let n=e.document;n.readyState==="loading"?n.addEventListener("DOMContentLoaded",()=>this.ready(),{once:!0}):this.ready()}receive(e){let n=kt(e);n&&this.apply(n)}apply(e){switch(e.type){case"setMode":this.setMode(e.mode,e.sticky===!0);return;case"setMarkers":We(e.markers,X);return;case"setSelection":this.selection.selectors=e.selector===null?[]:[e.selector],this.selection.forgetReport(),this.selection.place();return;case"setPreviewStyles":this.direct.clearPreview(),Xe(e.css);return;case"setDirectEdit":this.direct.setEnabled(e.enabled);return;case"probePaint":St(this.win).then(n=>this.send({type:"paint",...n}));return;case"setPreviewAttributes":Ve(e.attributes);return;case"scrollTo":this.win.scrollTo(e.x,e.y);return;case"deckGo":Ae(this.win,e);return;case"motionGo":this.motion.go(e);return;case"setTextEditing":this.text.set(e.selector,e.text,e.runs);return;case"pointerLeft":I(U);return}}ready(){let{win:e}=this,n=e.document.documentElement;n&&this.observer.observe(n,{subtree:!0,childList:!0,attributes:!0,characterData:!0}),this.send({type:"ready",url:e.location.href,title:e.document.title,scroll:{x:e.scrollX,y:e.scrollY},viewport:{width:e.innerWidth,height:e.innerHeight}}),this.isReady=!0,this.reportDeck(),this.motion.watch()}reportDeck(){if(!this.isReady)return;let e=ue(this.win.document);if(!e)return;let n=`${e.index}/${e.total}`;n!==this.deckSig&&(this.deckSig=n,this.send({type:"deck",index:e.index,total:e.total}))}setMode(e,n=!1){this.mode=e,this.sticky=n&&e==="edit",this.direct.refresh();let i=this.win.document.documentElement;e==="none"?(I(U),i&&i.style.removeProperty("cursor")):i&&(this.sticky?i.style.removeProperty("cursor"):i.style.setProperty("cursor","crosshair","important"))}onScroll(){this.selection.schedulePlace(),!this.scrollTimer&&(this.scrollTimer=this.win.setTimeout(()=>{this.scrollTimer=0,this.send({type:"scroll",x:this.win.scrollX,y:this.win.scrollY})},Mn))}onMove(e){!e.isTrusted||this.mode==="none"||Z(U,ye(e.clientX,e.clientY,this.sticky),!0,X)}onPress(e){if(!(!e.isTrusted||e.button!==0)&&!this.direct.press(e)){if(this.text.owns(e)){this.holdFromPage(e);return}if(e.type==="dblclick"&&this.text.typeFromDoubleClick(e,this.selection.selectors[0])){e.preventDefault(),e.stopImmediatePropagation();return}if(this.mode==="none"){this.holdFromPage(e);return}e.preventDefault(),e.stopImmediatePropagation(),e.type==="click"&&this.pick(e.clientX,e.clientY,e.shiftKey||e.metaKey||e.ctrlKey)}}holdFromPage(e){e.isTrusted&&((e instanceof KeyboardEvent?!this.keysHeld:!this.held)||e instanceof KeyboardEvent&&e.key==="Escape"||(e.stopImmediatePropagation(),e instanceof MouseEvent&&!this.text.owns(e)&&e.preventDefault()))}pick(e,n,i){let r=this.mode;if(r==="none")return;let o=ye(e,n,this.sticky),s=!o||o.el===this.win.document.documentElement||o.el===this.win.document.body;if(this.sticky&&!i&&s){this.send({type:"deselected"});return}if(!o)return;let l=be(o.el);if(!l)return;let a=r==="edit"?Qe(o.el,l,this.win.document):null;if(a){this.send({type:"pickRefused",purpose:"edit",reason:a});return}let d=M(l.path),c=this.selection.selectors;if(r!=="comment"&&(i||this.sticky||c.length>0)&&(this.selection.selectors=i?tt(c,d):[d],this.selection.place(),this.selection.selectors.length===0))return;let u=this.selection.selectors.length>0&&r!=="comment"?et(this.selection.selectors):[],p=u[0]??{selector:d,element:l},f=i&&r!=="comment";!f&&!this.sticky&&this.setMode("none"),this.send(nt(r,p,u,f))}onKey(e){if(!e.isTrusted||this.direct.key(e))return;let n=ze(e,this.win.navigator.platform,this.text.active);if(n){e.preventDefault(),e.stopImmediatePropagation(),this.send(n);return}let i=Ge(e,this.mode,this.text.active);i&&this.send({type:"pageKey",key:i});let r=this.mode!=="none"&&(!this.sticky||this.keysHeld);if(e.key!=="Escape"||!r){if(this.text.typeFromEnter(e))return;this.text.guardKey(e),this.holdFromPage(e);return}e.preventDefault(),e.stopImmediatePropagation(),this.sticky||this.setMode("none"),this.send({type:"escape"})}onPageEscape(e){!e.isTrusted||e.key!=="Escape"||this.mode!=="none"&&this.keysHeld||!this.text.owns(e)&&Ke(e)||this.send({type:"escape"})}};function An(t){let e=t.webkit?.messageHandlers?.[J];return e?t.top===t?n=>e.postMessage(n):null:t.parent&&t.parent!==t&&t.parent===t.top?n=>t.parent.postMessage({[J]:n},"*"):null}function Dt(t){if(t.mokunDesignPreview)return null;let e=An(t);if(!e)return null;let n=new ce(t,e);return Object.defineProperty(t,J,{value:Object.freeze({receive:i=>n.receive(i)}),configurable:!1,writable:!1}),n.start(),n}Dt(window);})();
"""#
// END GENERATED design-preview-agent

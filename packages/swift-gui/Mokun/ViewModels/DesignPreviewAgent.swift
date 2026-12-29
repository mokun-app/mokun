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
    /// The page's element became editable: the user types into it until the host ends it.
    case textTyping(selector: String)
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
        case "textTyping": return (payload["selector"] as? String).flatMap { $0.isEmpty ? nil : .textTyping(selector: $0) }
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
// BEGIN GENERATED design-preview-agent (scripts/build-whiteboard-editor.mjs)
/// The page agent (the IIFE the route injects), run in the preview's own content world.
let designPreviewAgentSource = #"""
"use strict";(()=>{var Pt=Object.defineProperty;var vt=(t,e,n)=>e in t?Pt(t,e,{enumerable:!0,configurable:!0,writable:!0,value:n}):t[e]=n;var m=(t,e,n)=>vt(t,typeof e!="symbol"?e+"":e,n);function M(t){return typeof t=="object"&&t!==null&&!Array.isArray(t)}function ve(t){return t.replace(/\s+/g," ").trim()}function F(t,e){let n=Array.from(t);return n.length>e?`${n.slice(0,e-1).join("").trimEnd()}…`:t}function A(t){return typeof t=="number"&&Number.isFinite(t)?t:void 0}function C(t){return typeof t=="string"&&t.length>0?t:void 0}function St(t){if(!M(t))return null;let e=C(t.tag),n=A(t.nthOfType),i=A(t.ofType);if(!e||n===void 0||i===void 0)return null;let r=C(t.id);return{tag:e,nthOfType:n,ofType:i,...r?{id:r,idUnique:t.idUnique===!0}:{}}}function Pe(t){let e=M(t)?t:{};return{x:A(e.x)??0,y:A(e.y)??0,width:A(e.width)??0,height:A(e.height)??0}}var kt=40,Dt=120;function Tt(t){if(!M(t))return;let e={};for(let[n,i]of Object.entries(t)){if(Object.keys(e).length>=kt)break;if(!/^-{0,2}[a-z][a-z0-9-]*$/.test(n)||typeof i!="string")continue;let r=i.replace(/\s+/g," ").trim();r&&(e[n]=F(r,Dt))}return Object.keys(e).length>0?e:void 0}function _(t,e={}){if(!M(t))return null;let n=C(t.tag);if(!n)return null;let i=Array.isArray(t.path)?t.path.map(St).filter(p=>p!==null):[],r={};if(M(t.attributes))for(let[p,h]of Object.entries(t.attributes))typeof h=="string"&&(r[p]=h);let o=Array.isArray(t.classes)?t.classes.filter(p=>typeof p=="string"&&p.length>0):[],s=Pe(t.viewport),l=C(t.id),a=C(t.frameUrl),c=e.role?.trim(),d=e.name?.replace(/\s+/g," ").trim(),u=Tt(t.computedStyles);return{tag:n,...c?{role:c}:{},...d?{name:d}:{},...l?{id:l}:{},classes:o,attributes:r,text:typeof t.text=="string"?t.text:"",textTruncated:t.textTruncated===!0,html:typeof t.html=="string"?t.html:"",htmlTruncated:t.htmlTruncated===!0,...u?{computedStyles:u}:{},rect:Pe(t.rect),viewport:{width:s.width,height:s.height},shadow:t.shadow===!0,...a?{frameUrl:a}:{},path:i.length>0?i:[{tag:n,nthOfType:1,ofType:1}]}}function Mt(t){let e="";for(let n=0;n<t.length;n+=1){let i=t.charAt(n),r=t.charCodeAt(n),o=r>=48&&r<=57&&(n===0||n===1&&t.charCodeAt(0)===45);r===0?e+="�":r>=1&&r<=31||r===127||o?e+=`\\${r.toString(16)} `:n===0&&r===45&&t.length===1?e+=`\\${i}`:r>=128||r===45||r===95||r>=48&&r<=57||r>=65&&r<=90||r>=97&&r<=122?e+=i:e+=`\\${i}`}return e}function x(t){let e=[];for(let n of t){if(n.id&&n.idUnique){e.unshift(`#${Mt(n.id)}`);break}if(e.unshift(n.ofType>1?`${n.tag}:nth-of-type(${n.nthOfType})`:n.tag),n.tag==="body")break}return e.join(" > ")}function At(t){let e=t.querySelector("[data-deck]");return e?[...e.children].filter(n=>n.hasAttribute("data-slide")):[]}function oe(t){let e=At(t),n=e.findIndex(i=>i.hasAttribute("data-current"));return n<0?null:{index:n,total:e.length}}function _t(t,e){let n=t.command==="next"?e.index+1:t.command==="prev"?e.index-1:t.index;return Math.max(0,Math.min(e.total-1,n))}function Se(t,e){let n=oe(t.document);if(!n)return;let i=_t(e,n);i!==n.index&&(t.location.hash=`#${i+1}`)}function P(t){return typeof t=="object"&&t!==null&&!Array.isArray(t)?t:null}function w(t){return typeof t=="number"&&Number.isFinite(t)?t:null}function ke(t){let e=P(t),n=w(e?.x),i=w(e?.y);return n===null||i===null?null:{x:n,y:i}}function j(t){if(typeof t=="string")try{return P(JSON.parse(t))}catch{return null}return P(t)}var se=2e4,Lt=200;function De(t){if(!Array.isArray(t)||t.length===0||t.length>Lt)return null;let e=t.filter(n=>typeof n=="string");return e.length===t.length&&e.join("").length<=se?e:null}var Rt=200,It=80;function le(t){let e=j(t),n=w(e?.duration),i=w(e?.time);if(!e||n===null||n<=0||i===null)return null;let r=(Array.isArray(e.scenes)?e.scenes:[]).flatMap(o=>{let s=P(o),l=w(s?.at);return typeof s?.id=="string"&&s.id&&s.id.length<=It&&l!==null&&l>=0&&l<=n?[{id:s.id,at:l}]:[]});return r.sort((o,s)=>o.at-s.at),{duration:n,scenes:r.slice(0,Rt),time:Math.min(n,Math.max(0,i)),playing:e.playing===!0}}var ae=["color","background-color","font-family","font-size","font-weight","line-height","padding","margin","gap","border-radius","border","box-shadow","display","width","height"];var Te=["color","background-color","font-size","font-weight","line-height","letter-spacing","text-align","padding","margin","border-radius","gap","display","object-fit"];var Me=/^data-(?!mokun)[a-z0-9-]{1,40}$/,Ae=new Set(["b","strong","i","em","u","s","small","mark","span","a","code","sup","sub","br"]);var W="mokunDesignPreview",ce="mokunDesignPreviewHost";function Ie(t){if(!(t.metaKey||t.ctrlKey)||t.altKey)return null;switch(t.key){case"+":case"=":return"in";case"-":case"_":return"out";case"0":return"reset";case"9":return"fit";default:return null}}function Nt(t,e){if(t.altKey||(/^Mac/i.test(e)?!t.metaKey||t.ctrlKey:!t.ctrlKey||t.metaKey))return null;let i=t.key.toLowerCase();return i==="z"?t.shiftKey?"redo":"undo":i==="y"&&!t.shiftKey&&/^Win/i.test(e)?"redo":null}function $(t,e){let n=t.composedPath()[0];if(!(n instanceof Element))return!1;let i=n.closest(e);return i!==null&&(!(i instanceof HTMLElement)||i.contentEditable!=="false")}var H="input, textarea, select, [contenteditable]";function Ne(t){if(t.defaultPrevented||$(t,H))return!0;let e=t.composedPath()[0];return e instanceof Element&&e.closest('dialog[open], [role="dialog"], [role="alertdialog"]')!==null}function Ot(t,e,n){if(t.isComposing||n)return null;let i=Nt(t,e);return i&&!$(t,`${H}, [role="textbox"]`)?i:null}function Oe(t,e,n){return e==="none"||n||t.isComposing||t.repeat||t.ctrlKey||t.metaKey||t.altKey||t.shiftKey||t.key.length!==1||!new RegExp("^\\p{L}$","u").test(t.key)||$(t,H)?null:t.key.toLowerCase()}function Ce(t,e,n){let i=Ie(t);if(i)return{type:"zoomKey",key:i};let r=Ot(t,e,n);return r?{type:"historyKey",direction:r}:null}var Ct=60,$t=40;function Ht(t){return ve(t.name||t.text||t.attributes["aria-label"]||"")}function Bt(t){return F(t.replace(/[/\\:]+/g," ").replace(/\s+/g," ").trim(),Ct)}function $e(t){let e=Ht(t);return Bt(e?`${t.tag} · ${F(e,$t)}`:t.id?`${t.tag}#${t.id}`:t.tag)}function He(t,e){let n=document.elementFromPoint(t,e),i=0,r=0;for(;n;){let s=n.shadowRoot;if(s){let l=s.elementFromPoint(t,e);if(l&&l!==n){n=l;continue}}if(n.localName==="iframe"||n.localName==="frame"){let l=null;try{l=n.contentDocument}catch{l=null}if(l){let a=n.getBoundingClientRect(),c=a.left+n.clientLeft,d=a.top+n.clientTop,u=l.elementFromPoint(t-c,e-d);if(u){t-=c,e-=d,i+=c,r+=d,n=u;continue}}}break}if(!n)return null;let o=n.getBoundingClientRect();return{el:n,left:o.left+i,top:o.top+r,width:o.width,height:o.height}}function X(t,e,n,i){let r=Reflect.get(window,t);if(!r||!r.host.isConnected){let s=document.createElement("mokun-pick-overlay");s.setAttribute("aria-hidden","true"),s.style.cssText="position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;display:block";let l=s.attachShadow({mode:"closed"}),a=document.createElement("div");a.style.cssText="position:fixed;box-sizing:border-box;pointer-events:none;border:2px solid "+i.selection+";border-radius:2px;"+(n?"background:"+i.hoverFill:"background:transparent"),l.appendChild(a),document.documentElement.appendChild(s),r={host:s,box:a},Object.defineProperty(window,t,{value:r,configurable:!0,writable:!0})}let o=!!e&&e.width>0&&e.height>0;return r.box.style.display=o?"block":"none",!e||!o?!1:(r.box.style.left=e.left+"px",r.box.style.top=e.top+"px",r.box.style.width=e.width+"px",r.box.style.height=e.height+"px",!0)}function k(t){let e=Reflect.get(window,t);return e&&(e.host.remove(),Reflect.set(window,t,void 0)),!0}function Kt(t,e,n){let r=[],o=t;for(;o&&o.nodeType===1&&r.length<40;){let s=o.localName,l={tag:s,nthOfType:1,ofType:1};if(o.id){l.id=o.id;try{l.idUnique=n.querySelectorAll("#"+e.CSS.escape(o.id)).length===1}catch{l.idUnique=!1}}let a=o.parentElement;if(a){let c=0;for(let d=a.firstElementChild;d;d=d.nextElementSibling)d.localName===s&&(c++,d===o&&(l.nthOfType=c));l.ofType=c}if(r.push(l),l.idUnique||s==="body")break;o=a}return r}function Gt(t,e){let n={};for(let i of e){let r=t.getPropertyValue(i).trim();r===""||r==="none"||r==="normal"||r==="auto"||r==="0px"||r==="rgba(0, 0, 0, 0)"||r.startsWith("0px none")||(n[i]=r)}return n}function zt(t){let e=!1;try{e=t.top!==t}catch{e=!0}return e}function L(t,e){let n=t&&t.nodeType===1?t:t?t.parentElement:null;if(!n)return null;let i=2e3,r=600,o=200,s=["type","name","href","src","alt","placeholder","title","aria-label","role","for","action","data-testid","data-test","data-test-id"],l=(b,T)=>{let re=typeof b=="string"?b:typeof b=="number"||typeof b=="boolean"?String(b):"";return re.length>T?re.slice(0,T):re},a={};for(let b of s){let T=n.getAttribute(b);T!=null&&T!==""&&(a[b]=l(T,o))}let c=n.innerText,u=(typeof c=="string"?c:n.textContent||"").replace(/\s+/g," ").trim(),p=n.outerHTML||"",h=n.ownerDocument&&n.ownerDocument.defaultView||window,g=n.getRootNode?n.getRootNode():n.ownerDocument,f=Kt(n,h,g),y=n.getBoundingClientRect(),z={tag:n.localName,classes:Array.prototype.slice.call(n.classList||[],0,12),attributes:a,text:l(u,r),textTruncated:u.length>r,html:l(p,i),htmlTruncated:p.length>i,rect:{x:Math.round(y.left),y:Math.round(y.top),width:Math.round(y.width),height:Math.round(y.height)},viewport:{width:h.innerWidth,height:h.innerHeight},shadow:g!==n.ownerDocument,path:f};if(n.id&&(z.id=n.id),zt(h)&&(z.frameUrl=h.location.href),e&&e.length>0){let b=Gt(h.getComputedStyle(n),e);Object.keys(b).length>0&&(z.computedStyles=b)}return z}function R(t){let e={},n=(t.getAttribute("role")||"").trim().split(/\s+/)[0]||"";n&&n!=="generic"&&n!=="none"&&n!=="presentation"&&(e.role=n);let i="",r=(t.getAttribute("aria-labelledby")||"").trim();if(r){let s=t.ownerDocument;i=r.split(/\s+/).map(l=>{let a=s.getElementById(l);return a&&a.textContent||""}).join(" ")}i.trim()||(i=t.getAttribute("aria-label")||""),!i.trim()&&t.localName==="img"&&(i=t.getAttribute("alt")||""),i.trim()||(i=t.getAttribute("title")||"");let o=i.replace(/\s+/g," ").trim();return o&&(e.name=o),e}function E(t){let e=(n,i)=>{let r=null;try{r=n.querySelector(t)}catch{return null}if(r||i>8)return r;let o=n.querySelectorAll("*");for(let s=0;s<o.length;s++){let l=o[s],a=null;if(l.shadowRoot&&(a=e(l.shadowRoot,i+1)),!a&&(l.localName==="iframe"||l.localName==="frame")){let c=null;try{c=l.contentDocument}catch{c=null}c&&(a=e(c,i+1))}if(a)return a}return null};return e(document,0)}function V(t){return Array.from(t.childNodes).filter(e=>e.nodeType===3&&(e.nodeValue??"").trim()!=="")}function Be(t){return Array.from(t.children).every(e=>Ae.has(e.localName)&&Be(e))}function de(t){if(t.children.length===0||!Be(t))return null;let e=V(t);return e.length>0?e.map(n=>(n.nodeValue??"").trim()):null}function Ft(t,e){let n=null;try{n=t.querySelector(e)}catch{return null}return n instanceof HTMLElement?n.children.length>0?de(n)?n:null:(n.textContent??"").trim()===""?null:n:null}var jt=(t,e)=>t.length===e.length&&t.every((n,i)=>n===e[i]),U=class{constructor(e,n,i,r=()=>{}){m(this,"doc",e);m(this,"report",n);m(this,"done",i);m(this,"typing",r);m(this,"edited",null);m(this,"wanted",null)}set(e,n,i){let r=this.wanted;if(this.wanted=null,e===null){this.end();return}this.edited?.selector!==e&&(this.end(),!this.arm(e))||(i!==void 0?this.showRuns(i):n!==void 0&&this.show(n),r===e&&this.type())}get active(){return this.edited?.typing===!0}armedAt(e){let n=this.edited;return n!==null&&!n.typing&&e.composedPath().includes(n.el)}type(e){let n=this.edited;if(!n||n.typing)return!1;n.typing=!0;let{el:i,runs:r}=n,o=i.textContent??"";!r&&o!==o.trim()&&(i.textContent=o.trim());for(let[s]of r?.children??[])s.setAttribute("contenteditable","false");return i.setAttribute("contenteditable","plaintext-only"),i.contentEditable!=="plaintext-only"&&i.setAttribute("contenteditable","true"),i.addEventListener("input",n.onInput),i.focus({preventScroll:!0}),(!e||!this.caretAt(i,e))&&this.caretToEnd(i),this.typing(n.selector),!0}typeWhenArmed(e){this.wanted=e}typeFromDoubleClick(e,n){if(this.armedAt(e))return this.type({x:e.clientX,y:e.clientY});let i=n?E(n):null;return!n||!i||!e.composedPath().includes(i)?!1:(this.typeWhenArmed(n),!0)}typeFromEnter(e){return e.key!=="Enter"||e.isComposing||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||$(e,H)||!this.type()?!1:(e.preventDefault(),e.stopImmediatePropagation(),!0)}owns(e){return this.active&&e.composedPath().includes(this.edited.el)}guardKey(e){!this.edited||!this.owns(e)||e.isComposing||e.key!=="Enter"&&e.key!=="Tab"||(e.preventDefault(),(e.key==="Tab"||!e.shiftKey)&&this.done(this.edited.selector))}arm(e){let n=Ft(this.doc,e);if(!n)return!1;let i=n.children.length>0,r=()=>{let s=(n.textContent??"").trim();i?this.report(e,s,V(n).map(l=>(l.nodeValue??"").trim())):this.report(e,s)},o=n.textContent??"";return this.edited={el:n,selector:e,text:o,runs:i?{nodes:V(n).map(s=>({node:s,data:s.data})),html:n.innerHTML,children:Array.from(n.children).filter(s=>s instanceof HTMLElement).map(s=>[s,s.getAttribute("contenteditable")])}:null,editable:n.getAttribute("contenteditable"),typing:!1,onInput:r},!0}show(e){let n=this.edited;!n||(n.el.textContent??"").trim()===e.trim()||(n.el.textContent=e,n.typing&&this.caretToEnd(n.el))}showRuns(e){let n=this.edited;if(!n)return;let{el:i}=n,r=V(i);r.length===e.length&&(jt(r.map(o=>(o.nodeValue??"").trim()),e.map(o=>o.trim()))||(r.forEach((o,s)=>{let l=o.data,a=/^\s*/.exec(l)[0],c=l.slice(l.trimEnd().length);o.data=a+e[s].trim()+c}),n.typing&&this.caretToEnd(i)))}end(){let e=this.edited;if(!e||(this.edited=null,!e.typing))return;let{el:n}=e;n.removeEventListener("input",e.onInput),e.runs&&this.settleRuns(n,e.runs),e.editable===null?n.removeAttribute("contenteditable"):n.setAttribute("contenteditable",e.editable),this.doc.activeElement===n&&n.blur()}settleRuns(e,n){if(!(n.nodes.every(({node:r})=>r.parentNode===e)&&n.children.every(([r])=>r.parentNode===e))){e.innerHTML=n.html;return}for(let[r,o]of n.children)o===null?r.removeAttribute("contenteditable"):r.setAttribute("contenteditable",o)}caretAt(e,n){let i=this.doc.caretRangeFromPoint?.(n.x,n.y),r=this.doc.getSelection();return!i||!r||!e.contains(i.startContainer)?!1:(r.removeAllRanges(),r.addRange(i),!0)}caretToEnd(e){let n=this.doc.getSelection();if(!n)return;let i=this.doc.createRange();i.selectNodeContents(e),i.collapse(!1),n.removeAllRanges(),n.addRange(i)}};function Wt(t){let e=document.createElement("style");return e.textContent=".m{position:fixed;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:"+t.pin+";color:"+t.pinInk+";font:600 11px/20px -apple-system,system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px "+t.pinInk+",0 2px 6px "+t.pinShadow+";}.o{position:fixed;border:2px solid "+t.pinOutline+";border-radius:4px;box-sizing:border-box;}",e}function ue(t,e,n,i){let r=null;try{r=t.querySelector(e)}catch{return null}if(r||n>8)return r;let o=t.querySelectorAll("*");for(let s=0;s<o.length;s++){let l=o[s];if(l===i)continue;let a=null;if(l.shadowRoot&&(a=ue(l.shadowRoot,e,n+1,i)),!a&&(l.localName==="iframe"||l.localName==="frame")){let c=null;try{c=l.contentDocument}catch{c=null}c&&(a=ue(c,e,n+1,i))}if(a)return a}return null}function Xt(t){let e=t.getBoundingClientRect(),n={left:e.left,top:e.top,right:e.right,bottom:e.bottom};if(e.width+e.height===0)return null;let i=getComputedStyle(t);if(i.visibility==="hidden")return null;let r=i.position;for(let o=t.parentElement;o&&o!==document.body;o=o.parentElement){let s=getComputedStyle(o),l=s.transform!=="none";if(r==="fixed"&&!l||r==="absolute"&&!l&&s.position==="static"||(r=s.position,s.overflowX==="visible"&&s.overflowY==="visible"))continue;let a=o.getBoundingClientRect();if(n.left=Math.max(n.left,a.left),n.top=Math.max(n.top,a.top),n.right=Math.min(n.right,a.right),n.bottom=Math.min(n.bottom,a.bottom),n.right<=n.left||n.bottom<=n.top)return null}return n}function Vt(t,e){for(let{marker:n,outline:i,badge:r}of t){let o=e(n.selector),s=o?Xt(o):null;i.style.display=r.style.display=s?"":"none",s&&(Object.assign(i.style,{left:s.left+"px",top:s.top+"px",width:s.right-s.left+"px",height:s.bottom-s.top+"px"}),Object.assign(r.style,{left:Math.max(0,s.right-10)+"px",top:Math.max(0,s.top-10)+"px"}))}}function Ut(t,e){let n=0,i=()=>{n||(n=requestAnimationFrame(()=>{n=0,t()}))};addEventListener("scroll",i,!0),addEventListener("resize",i),addEventListener("transitionend",i,!0),addEventListener("animationend",i,!0);let r=new MutationObserver(()=>{e(),i()});return r.observe(document.documentElement,{subtree:!0,childList:!0,attributes:!0,characterData:!0}),()=>{r.disconnect(),removeEventListener("scroll",i,!0),removeEventListener("resize",i),removeEventListener("transitionend",i,!0),removeEventListener("animationend",i,!0),n&&cancelAnimationFrame(n)}}function Ke(t,e){let n="__mokunPaneMarkers",i=JSON.stringify(t),r=Reflect.get(window,n);if(r&&r.sig===i&&document.getElementById("mokun-pane-markers"))return t.length;r&&r.stop();let o=document.getElementById("mokun-pane-markers");if(o&&o.remove(),!t.length||!document.documentElement)return Reflect.set(window,n,void 0),0;let s=document.createElement("div");s.id="mokun-pane-markers",s.setAttribute("aria-hidden","true"),s.style.cssText="position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:strict;";let l=s.attachShadow({mode:"open"});l.appendChild(Wt(e));let a=t.map(g=>{let f=document.createElement("div");f.className="o";let y=document.createElement("div");return y.className="m",y.textContent=String(g.n),y.title=g.label||"",l.append(f,y),{marker:g,outline:f,badge:y}});document.documentElement.appendChild(s);let c=new Map,d=g=>{if(c.has(g))return c.get(g)??null;let f=ue(document,g,0,s);return c.set(g,f),f},u=()=>Vt(a,d),p=Ut(u,()=>c.clear());return u(),Reflect.set(window,n,{sig:i,stop:p}),a.length}function Ge(t){let e="mokun-design-edits-preview",n=document.getElementById(e);return t==null?(n&&n.remove(),!0):(n||(n=document.createElement("style"),n.id=e,(document.head||document.documentElement).appendChild(n)),n.textContent=t,!0)}function ze(t){let e="__mokunPreviewAttributes",n=document.documentElement;if(!n)return!1;let i=Reflect.get(window,e)??{},r=t||{};for(let o of Object.keys(i)){if(o in r)continue;let s=i[o];s==null?n.removeAttribute(o):n.setAttribute(o,s),delete i[o]}for(let o of Object.keys(r)){if(!/^data-[a-z0-9-]+$/.test(o))continue;o in i||(i[o]=n.getAttribute(o));let s=r[o];s==null?n.removeAttribute(o):n.setAttribute(o,s)}return Reflect.set(window,e,i),!0}function Fe(t,e){let n=null;try{n=document.querySelector(t)}catch{return null}if(!n)return null;let i=getComputedStyle(n),r={};for(let s of e)r[s]=i.getPropertyValue(s).trim();let o=(n.textContent||"").trim();return n.children.length===0&&o.length>0?{text:o,style:r}:{style:r}}var Yt=new Set(["img","svg","video","audio","canvas","picture","iframe","object","embed","input","textarea","select","button","hr","progress","meter"]);function We(t){let e=[];for(let r=t;r;r=r.parentElement)e.push(r);let n=t.ownerDocument,i=e.map(()=>!1);for(let r=e.length-1;r>=0;r--){let o=e[r],s=e[r+1];i[r]=qt(o,n)||s!==void 0&&i[r+1]&&Jt(o,s)}for(let r=0;r<e.length;r++){if(i[r])return null;if(Zt(e[r]))return e[r]}return t}function qt(t,e){return t===e.documentElement||t===e.body||t.hasAttribute("data-deck")||t.hasAttribute("data-slide")}function Jt(t,e){let n=t.getBoundingClientRect(),i=e.getBoundingClientRect();return Math.abs(n.left-i.left)<=1&&Math.abs(n.top-i.top)<=1&&Math.abs(n.right-i.right)<=1&&Math.abs(n.bottom-i.bottom)<=1}function Zt(t){if(Yt.has(t.localName))return!0;for(let n of t.childNodes)if(n.nodeType===3&&/\S/.test(n.textContent??""))return!0;let e=t.ownerDocument.defaultView?.getComputedStyle(t);return!e||Qt(e)}function Qt(t){return t.backgroundImage!=="none"||t.boxShadow!=="none"||je(t.backgroundColor)?!0:["Top","Right","Bottom","Left"].some(e=>parseFloat(t[`border${e}Width`])>0&&t[`border${e}Style`]!=="none"&&je(t[`border${e}Color`]))}function je(t){if(t==="transparent"||t==="")return!1;let e=/\(([^)]*)\)/.exec(t)?.[1]?.split(/[\s,/]+/).filter(Boolean)??[];return e.length<4||parseFloat(e[3])!==0}function en(t){if(!t)return null;if(t.localName==="img")return t;if(t.localName!=="picture")return null;let e=Array.from(t.children).filter(n=>n.localName==="img");return e.length===1?e[0]:null}function Xe(t,e){let n=t.getAttribute("alt");return{selector:e,src:t.getAttribute("src")??"",...t.currentSrc?{currentSrc:t.currentSrc}:{},...n!==null?{alt:n}:{},objectFit:getComputedStyle(t).objectFit||"fill",srcset:t.hasAttribute("srcset")||t.parentElement?.localName==="picture",inPicture:t.parentElement?.localName==="picture"}}function Ve(t){let e=E(t),n=en(e);if(!n)return{};if(n===e)return{image:Xe(n,t)};let i=_(L(n),R(n));return i?{image:Xe(n,x(i.path))}:{}}function pe(t,e,n){let i=He(t,e);if(!i||!n)return i;let r=We(i.el);if(!r||r===i.el)return r?i:null;let o=i.el.getBoundingClientRect(),s=r.getBoundingClientRect();return{el:r,left:s.left+i.left-o.left,top:s.top+i.top-o.top,width:s.width,height:s.height}}function me(t){return _(L(t,ae),R(t))}function Ue(t,e,n){let i=t.ownerDocument!==n;return e.shadow?"shadow":i?"frame":null}function Ye(t){return t.flatMap(e=>{let n=E(e),i=n?me(n):null;return i?[{selector:x(i.path),element:i}]:[]})}function qe(t,e){return t.includes(e)?t.filter(n=>n!==e):t.length<12?[...t,e]:[...t]}function tn(t){let e=Fe(t,Te),n=e&&e.text===void 0?E(t):null,i=n?de(n):null,r=e&&i?{...e,runs:i}:e;return{...r?{style:r}:{},...Ve(t)}}function Je(t,e,n,i){return{type:"picked",purpose:t,element:e.element,selector:e.selector,label:$e(e.element),...t==="edit"?tn(e.selector):{},collecting:i,elements:(n.length>0?n:[e]).map(r=>r.element)}}var I=(t,e)=>`rgba(${t[0]},${t[1]},${t[2]},${e})`,v=t=>`rgb(${t[0]},${t[1]},${t[2]})`,Y=[37,99,235],he=[234,88,12],nn=[22,163,74],Ze=[255,255,255],ge=[0,0,0],rn=[24,24,27],on=.16,sn=.1,ln=.55,an=.18,cn=.2,dn=.3,B={selection:v(Y),hoverFill:I(Y,on),pin:v(he),pinOutline:I(he,ln),pinInk:v(Ze),pinShadow:I(ge,dn)},N={selection:v(Y),margin:v(he),padding:v(nn),tooltip:v(rn),face:v(Ze),rim:I(ge,an),shadow:I(ge,cn),ghostFill:I(Y,sn)};var Qe="__mokunSelectionOverlay",et=t=>t===0?Qe:`${Qe}${t}`,q=class{constructor(e,n,i){m(this,"win",e);m(this,"send",n);m(this,"beforePlace",i);m(this,"selectors",[]);m(this,"outlined",0);m(this,"frame",0);m(this,"reported","")}forgetReport(){this.reported=""}schedulePlace(){this.selectors.length===0||this.frame||(this.frame=this.win.requestAnimationFrame(()=>{this.frame=0,this.place()}))}place(){this.beforePlace();let e={width:this.win.innerWidth,height:this.win.innerHeight},n=this.selectors.map(s=>{let l=E(s);return l?l.getBoundingClientRect():null});n.forEach((s,l)=>X(et(l),s?{left:s.left,top:s.top,width:s.width,height:s.height}:null,!1,B));for(let s=n.length;s<this.outlined;s++)k(et(s));this.outlined=n.length;let i=n[0]??null;if(n.length===0&&this.reported==="")return;let r=i?{x:Math.round(i.left),y:Math.round(i.top),width:Math.round(i.width),height:Math.round(i.height)}:null,o=JSON.stringify([r,e]);o!==this.reported&&(this.reported=o,this.send({type:"selectionRect",rect:r,viewport:e}))}};var J=(t,e,n,i)=>({x:t-n/2,y:e-i/2,w:n,h:i});function it(t,e){let n=t.left+t.width,i=t.top+t.height,r=t.left+t.width/2,o=t.top+t.height/2,s=[];e.resize&&s.push({id:"resize:se",...J(n,i,10,10),shape:"square"},{id:"resize:e",...J(n,o,8,8),shape:"square"},{id:"resize:s",...J(r,i,8,8),shape:"square"});let l=(d,u,p)=>{let h=d==="left"||d==="right";return J(u,p,h?6:18,h?18:6)},a=(d,u)=>{let p=d==="margin"?14:-14;return u==="top"?[r,t.top-p]:u==="bottom"?[r,i+p]:u==="left"?[t.left-p,o]:[n+p,o]},c=Math.min(t.width,t.height)>=40?["margin","padding"]:["margin"];for(let d of c)for(let u of["top","right","bottom","left"]){let[p,h]=a(d,u);s.push({id:`${d}:${u}`,...l(u,p,h),shape:"pill"})}return s.map(d=>({...d,hit:!0}))}function rt(t,e,n){return t.find(i=>i.hit&&e>=i.x-3&&e<=i.x+i.w+3&&n>=i.y-3&&n<=i.y+i.h+3)??null}var ot=(t,e,n)=>e>=t.left&&e<=t.left+t.width&&n>=t.top&&n<=t.top+t.height;function st(t){if(t.length===0)return null;let e=Math.min(...t.map(o=>o.left)),n=Math.min(...t.map(o=>o.top)),i=Math.max(...t.map(o=>o.left+o.width)),r=Math.max(...t.map(o=>o.top+o.height));return{left:e,top:n,width:i-e,height:r-n}}var O=24,fe=2,Z=[["x","start"],["x","center"],["x","end"],["y","start"],["y","center"],["y","end"],["x","distribute"],["y","distribute"]];function lt(t,e){let n=Z.length*(O+fe)-fe,i=Math.min(Math.max(4,t.left+t.width/2-n/2),Math.max(4,e.width-n-4)),r=t.top-O-8,o=r>=4?r:Math.min(t.top+t.height+8,e.height-O-4);return Z.map(([s,l],a)=>({id:`align:${s}:${l}`,x:i+a*(O+fe),y:o,w:O,h:O,shape:"button",hit:!0}))}function at(t,e,n,i,r){let o=e==="top"?-r:e==="bottom"?r:e==="left"?-i:i,s=Math.round(n+(t==="margin"?o:-o));return t==="padding"?Math.max(0,s):s}var tt=8;function ct(t,e,n,i){return{width:t==="s"?null:Math.max(tt,Math.round(e.width+n)),height:t==="e"?null:Math.max(tt,Math.round(e.height+i))}}var nt=(t,e,n)=>{let i=Math.max(t.left-e,0,e-(t.left+t.width)),r=Math.max(t.top-n,0,n-(t.top+t.height));return Math.hypot(i,r)};function ye(t,e){return Math.min(t.top+t.height,e.top+e.height)-Math.max(t.top,e.top)>=Math.min(t.height,e.height)/2}function dt(t,e,n,i){let r=t.find(p=>p.index===e)?.box,o=t.filter(p=>p.index!==e);if(!r||o.length===0)return null;let s=o.reduce((p,h)=>nt(h.box,n,i)<nt(p.box,n,i)?h:p),l=s.box,a=ye(l,r)?n<l.left+l.width/2?"before":"after":i<l.top+l.height/2?"before":"after",c=t.map(p=>p.index),d=c.indexOf(s.index);return(a==="before"?c[d-1]===e:c[d+1]===e)?null:{index:s.index,position:a}}function ut(t,e,n){let i=e.position==="before";if(n)return{id:"drop",x:i?t.left-2:t.left+t.width+1,y:t.top,w:3,h:t.height,shape:"line"};let r=i?t.top-2:t.top+t.height+1;return{id:"drop",x:t.left,y:r,w:t.width,h:3,shape:"line"}}var S=t=>{let e=t.getBoundingClientRect();return{left:e.left,top:e.top,width:e.width,height:e.height}};function pt(t,e,n,i,r){let o={...n,dx:0,dy:0,preview:r},{el:s,selector:l}=i,[a,c=""]=e.split(":"),d=t.getComputedStyle(s),u=g=>Number.parseFloat(d.getPropertyValue(g))||0;if(a==="align")return{...o,kind:"button",id:e};if(a==="margin"||a==="padding"){let g=c,f=u(`${a}-${g}`);return{...o,kind:"spacing",selector:l,spacing:a,side:g,start:f,value:f}}if(a==="resize"){let g=d.boxSizing==="content-box",f={x:g?u("padding-left")+u("padding-right")+u("border-left-width")+u("border-right-width"):0,y:g?u("padding-top")+u("padding-bottom")+u("border-top-width")+u("border-bottom-width"):0};return{...o,kind:"resize",selector:l,handle:c,start:S(s),extra:f,width:null,height:null}}let p=Array.from(s.parentElement?.children??[]),h=p.indexOf(s);return{...o,kind:"move",el:s,index:h,siblings:p.map((g,f)=>({index:f,box:S(g)})).filter(g=>g.box.width>0&&g.box.height>0||g.index===h),box:S(s),started:!1,drop:null}}function mt(t,e){if(t.dx=e.x-t.x,t.dy=e.y-t.y,t.kind==="move")t.started||(t.started=Math.hypot(t.dx,t.dy)>=4),t.drop=t.started?dt(t.siblings,t.index,e.x,e.y):null;else{if(t.kind==="spacing")return t.value=at(t.spacing,t.side,t.start,t.dx,t.dy),{[`${t.spacing}-${t.side}`]:`${t.value}px`};if(t.kind==="resize"){let n=ct(t.handle,t.start,t.dx,t.dy);return t.width=n.width,t.height=n.height,{...n.width!==null?{width:`${Math.max(0,n.width-t.extra.x)}px`}:{},...n.height!==null?{height:`${Math.max(0,n.height-t.extra.y)}px`}:{}}}}return null}function ht(t){let e=(n,i)=>`${Math.max(0,n-i)}px`;return{...t.width!==null&&t.width!==Math.round(t.start.width)?{width:e(t.width,t.extra.x)}:{},...t.height!==null&&t.height!==Math.round(t.start.height)?{height:e(t.height,t.extra.y)}:{}}}function gt(t,e){if((t.kind==="spacing"||t.kind==="resize")&&e){let o=(s,l,a)=>[{id:"badge",x:s,y:l,w:0,h:0,shape:"badge",text:a}];return t.kind==="spacing"?o(e.left+e.width/2+10,e.top-26,`${t.value}`):o(e.left+e.width+10,e.top+e.height+10,`${Math.round(e.width)} × ${Math.round(e.height)}`)}if(t.kind!=="move"||!t.started)return[];let{box:n}=t,i=[{id:"ghost",x:n.left+t.dx,y:n.top+t.dy,w:n.width,h:n.height,shape:"ghost"}],r=t.drop&&t.siblings.find(o=>o.index===t.drop.index);return r&&t.drop&&i.push(ut(r.box,t.drop,ye(r.box,n))),i}var be="__mokunDirectEditOverlay",{selection:Q,margin:pn,padding:mn,face:Ee}=N,hn={"x:start":"2,2,1.5,12 4,4,9,3 4,9,5,3","x:center":"7.25,2,1.5,12 3,4,10,3 5,9,6,3","x:end":"12.5,2,1.5,12 3,4,9,3 7,9,5,3","y:start":"2,2,12,1.5 4,4,3,9 9,4,3,5","y:center":"2,7.25,12,1.5 4,3,3,10 9,5,3,6","y:end":"2,12.5,12,1.5 4,3,3,9 9,7,3,5","x:distribute":"2,2,1.5,12 12.5,2,1.5,12 6.5,4,3,8","y:distribute":"2,2,12,1.5 2,12.5,12,1.5 4,6.5,8,3"},gn=(t,e)=>`<svg viewBox="0 0 16 16" width="16" height="16" fill="${Q}">${(hn[`${t}:${e}`]??"").split(" ").map(n=>{let[i,r,o,s]=n.split(",");return`<rect x="${i}" y="${r}" width="${o}" height="${s}" rx=".5"/>`}).join("")}</svg>`;function fn(t){let e=`position:fixed;box-sizing:border-box;left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;`;switch(t.shape){case"square":return`${e}background:${Ee};border:1.5px solid ${Q};border-radius:2px;`;case"pill":return`${e}background:${t.id.startsWith("margin")?pn:mn};border-radius:3px;`;case"button":return`${e}display:flex;align-items:center;justify-content:center;background:${Ee};border:1px solid ${N.rim};border-radius:5px;box-shadow:0 1px 3px ${N.shadow};`;case"line":return`${e}background:${Q};border-radius:2px;`;case"ghost":return`${e}border:1.5px dashed ${Q};background:${N.ghostFill};border-radius:3px;`;case"badge":return`${e}width:auto;height:auto;padding:1px 6px;background:${N.tooltip};color:${Ee};border-radius:4px;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;`}}function yn(t){let e=Z.find(([n,i])=>t.id===`align:${n}:${i}`);return e?gn(e[0],e[1]):""}function we(t,e){let n=t.defaultView;if(!n)return;let i=Reflect.get(n,be);if(e.length===0){i&&i.host.remove(),Reflect.set(n,be,void 0);return}if(!i||!i.host.isConnected){let o=t.createElement("mokun-direct-overlay");o.setAttribute("aria-hidden","true"),o.style.cssText="position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;display:block",i={host:o,root:o.attachShadow({mode:"closed"})},t.documentElement.appendChild(o),Reflect.set(n,be,i)}let r=e.map(o=>{let s=t.createElement("div");return s.style.cssText=`${fn(o)}pointer-events:none;`,o.shape==="badge"&&(s.textContent=o.text??""),o.shape==="button"&&(s.innerHTML=yn(o)),s});i.root.replaceChildren(...r)}var ft="mokun-direct-edit-preview",yt=t=>new Map([...t].map(([e,n])=>[e,{...n}]));function ee(t,e){let n=t.getElementById(ft);if(e.size===0){n?.remove();return}n||(n=t.createElement("style"),n.id=ft,(t.head||t.documentElement).appendChild(n)),n.textContent=[...e].map(([i,r])=>`${i} { ${Object.entries(r).map(([o,s])=>`${o}: ${s} !important;`).join(" ")} }`).join(" ")}var bn={"resize:e":"ew-resize","resize:s":"ns-resize","resize:se":"nwse-resize","margin:left":"ew-resize","margin:right":"ew-resize","padding:left":"ew-resize","padding:right":"ew-resize","margin:top":"ns-resize","margin:bottom":"ns-resize","padding:top":"ns-resize","padding:bottom":"ns-resize",move:"grab"};function xe(t){let e=L(t),n=e?_(e,R(t)):null;return n?x(n.path):""}function K(t){t.preventDefault(),t.stopImmediatePropagation()}var te=class{constructor(e,n){m(this,"win",e);m(this,"host",n);m(this,"enabled",!1);m(this,"drag",null);m(this,"preview",new Map);m(this,"cursor",!1);m(this,"swallowClick",!1)}setEnabled(e){this.enabled=e,e||this.cancel(),this.refresh()}clearPreview(){this.preview=new Map,ee(this.win.document,this.preview)}start(){for(let e of["pointermove","mousemove"])this.win.addEventListener(e,n=>this.onMove(n),!0);this.win.addEventListener("pointercancel",()=>this.cancel(),!0),this.win.addEventListener("blur",()=>this.cancel())}get active(){return this.enabled&&!this.host.picking()&&!this.host.editingText()&&this.host.selections().length>0}targets(){let e=this.win.document,n=this.host.selections().map(r=>E(r));return n.every(r=>r instanceof this.win.HTMLElement&&r.ownerDocument===e&&r.getRootNode()===e)?n:[]}parts(){let e=this.targets(),n=e[0];if(!n)return[];if(e.length===1){let o=this.win.getComputedStyle(n).display;return it(S(n),{resize:o!=="inline"&&o!=="contents"})}let i=n.parentElement;if(!i||e.some(o=>o.parentElement!==i))return[];let r={width:this.win.innerWidth,height:this.win.innerHeight};return lt(st(e.map(S)),r)}hit(e,n){let i=rt(this.parts(),e,n);if(i)return i.id;let r=this.targets();return r.length===1&&ot(S(r[0]),e,n)?"move":null}press(e){if(!e.isTrusted||e.button!==0)return!1;if(e.type==="click"&&this.swallowClick)return this.swallowClick=!1,K(e),!0;if(e.type==="pointerdown"&&(this.swallowClick=!1),e.type==="pointerup")return this.drag?(K(e),this.finish(e.clientX,e.clientY),!0):!1;if(e.type!=="pointerdown"||!this.active)return!1;let n=this.hit(e.clientX,e.clientY),i=this.targets()[0];if(!n||!i)return!1;let r={el:i,selector:this.host.selections()[0]},o={x:e.clientX,y:e.clientY};return this.drag=pt(this.win,n,o,r,yt(this.preview)),this.host.gestureStarted(),K(e),!0}key(e){return!this.drag||e.key!=="Escape"?!1:(K(e),this.cancel(),!0)}onMove(e){if(!e.isTrusted)return;let n=this.drag;if(!n){e.type==="pointermove"&&this.hover(e.clientX,e.clientY);return}if(K(e),e.type!=="pointermove")return;if(e.buttons===0)return this.cancel();let i=mt(n,{x:e.clientX,y:e.clientY});i&&"selector"in n&&(this.preview.set(n.selector,{...this.preview.get(n.selector),...i}),ee(this.win.document,this.preview)),this.refresh()}finish(e,n){let i=this.drag;if(this.drag=null,!!i){if(this.swallowClick=i.kind==="move"?i.started:i.kind!=="button"&&(i.dx!==0||i.dy!==0),i.kind==="button")this.hit(e,n)===i.id&&this.sendAlign(i.id);else if(i.kind==="move")i.drop&&this.commitMove(i.el,i.drop);else if(i.kind==="spacing")if(i.value===i.start)this.restore(i.preview);else{let r={[i.side]:`${i.value}px`};this.sendEdit({kind:"spacing",selector:i.selector,[i.spacing]:r})}else{let r=ht(i);Object.keys(r).length===0?this.restore(i.preview):this.sendEdit({kind:"resize",selector:i.selector,...r})}this.refresh()}}sendEdit(e,n){this.host.send({type:"directEdit",edit:e,...n?{selection:n}:{}})}commitMove(e,n){let i=e.parentElement?.children[n.index];if(!i)return;let r=xe(e),o=xe(i);n.position==="before"?i.before(e):i.after(e);let s=xe(e);this.host.reselect([s]),this.sendEdit({kind:"reorder",selector:r,relativeTo:o,position:n.position},[s])}sendAlign(e){let n=this.targets()[0]?.parentElement,[,i,r]=e.split(":");if(!n)return;let{display:o,flexDirection:s}=this.win.getComputedStyle(n);this.sendEdit({kind:"align",selectors:this.host.selections(),axis:i,mode:r,container:{display:o,...o.includes("flex")?{direction:s}:{}}})}cancel(){let e=this.drag;this.drag=null,e&&this.restore(e.preview),this.refresh()}restore(e){this.preview=e,ee(this.win.document,this.preview)}hover(e,n){let i=this.win.document.documentElement,r=this.active?bn[this.hit(e,n)??""]:void 0;r?(i.style.setProperty("cursor",r,"important"),this.cursor=!0):this.cursor&&(i.style.removeProperty("cursor"),this.cursor=!1)}refresh(){if(!this.active&&!this.drag)return we(this.win.document,[]);let e=this.drag,n=this.targets()[0],i=e?gt(e,n?S(n):null):[];we(this.win.document,this.parts().concat(i))}};var En=250,wn=100,D={stateAttribute:"data-mokun-motion-state",stateEvent:"mokun-motion-state",commandAttribute:"data-mokun-motion-command",commandEvent:"mokun-motion-command",playingReportMs:En,pollMs:wn};function xn(t,e){let n=t.document,i=n.documentElement,r="",o=-1,s=-1e9,l=()=>{let c=t.__mokunMotion,d=c&&c.timeline;if(!c||!d||!(c.duration>0))return null;let u=t.anime&&t.anime.engine,p=u&&u.timeUnit==="s"?1:1e3,h=typeof d.iterationCurrentTime=="number"?d.iterationCurrentTime:d.currentTime,g=Number(h)/p,f=Math.min(c.duration,Math.max(0,Number.isFinite(g)?g:0));return{duration:c.duration,scenes:c.scenes(),time:Math.round(f*1e3)/1e3,playing:d.paused===!1&&d.completed!==!0}},a=c=>{let d=l();if(!d)return;let u=JSON.stringify([d.duration,d.scenes,d.playing]),p=u!==r,h=t.performance.now();!c&&!p&&(d.time===o||d.playing&&h-s<e.playingReportMs)||(r=u,o=d.time,s=h,i.setAttribute(e.stateAttribute,JSON.stringify(d)),n.dispatchEvent(new t.Event(e.stateEvent)))};n.addEventListener(e.commandEvent,()=>{let c=t.__mokunMotion;if(!c)return;let[d,u]=String(i.getAttribute(e.commandAttribute)).split(":");if(d==="seek"&&Number.isFinite(Number(u)))c.seek(Number(u));else if(d==="play"){let p=l();p&&p.time>=p.duration-.001&&c.seek(0),c.timeline.play()}else d==="pause"&&c.timeline.pause();a(!0)}),t.setInterval(()=>a(!1),e.pollMs),a(!0)}function Pn(t){return t.command==="seek"?`seek:${t.time}`:t.command}var ne=class{constructor(e,n){m(this,"win",e);m(this,"send",n);m(this,"bridged",!1);m(this,"last","")}watch(){let{document:e}=this.win,n=e.documentElement;if(this.bridged||!n||!n.hasAttribute("data-duration"))return;this.bridged=!0,e.addEventListener(D.stateEvent,()=>this.report());let i=e.createElement("script");i.textContent=`(${xn.toString()})(window, ${JSON.stringify(D)});`,(e.head??n).appendChild(i),i.remove()}go(e){let{document:n}=this.win;this.bridged&&(n.documentElement.setAttribute(D.commandAttribute,Pn(e)),n.dispatchEvent(new Event(D.commandEvent)))}report(){let e=this.win.document.documentElement.getAttribute(D.stateAttribute);if(!e||e===this.last)return;this.last=e;let n=le(e);n&&this.send(n)}};function vn(t){if(!t)return"none";let e=t.scrollHeight-t.clientHeight;return e>0&&t.scrollTop*2>e?"auto":"none"}function bt(t){let e=t.document;if(typeof CSSStyleSheet!="function"||!e.adoptedStyleSheets)return;let n=new CSSStyleSheet,i=null,r=()=>{let o=vn(e.scrollingElement);o!==i&&(i=o,n.replaceSync(`html, body { overscroll-behavior-x: none !important; overscroll-behavior-y: ${o} !important; }`))};r(),e.adoptedStyleSheets=[...e.adoptedStyleSheets,n],t.addEventListener("scroll",r,{passive:!0}),t.addEventListener("resize",r,{passive:!0})}var Sn=new Set(["SCRIPT","STYLE","LINK","META","TEMPLATE","NOSCRIPT","BR","TITLE","HEAD"]),kn=200;async function Et(t){await new Promise(o=>{let s=t.setTimeout(o,kn);t.requestAnimationFrame(()=>t.requestAnimationFrame(()=>{t.clearTimeout(s),o()}))});let e=t.document,n=e.body;if(!n)return{state:e.readyState,visible:0,text:0};let i=0,r=n.querySelectorAll("*");for(let o=0;o<r.length&&o<2e3&&i<3;o+=1){let s=r[o];if(Sn.has(s.tagName))continue;let l=s.getBoundingClientRect();if(l.width<1||l.height<1)continue;let a=t.getComputedStyle(s);a.display==="none"||a.visibility==="hidden"||Number(a.opacity)===0||(i+=1)}return{state:e.readyState,visible:i,text:(n.innerText||"").trim().length}}var Dn=["none","reference","edit","comment"];function Tn(t){if(!Array.isArray(t.markers))return null;let e=[];for(let n of t.markers){let i=P(n),r=w(i?.n);!i||r===null||typeof i.selector!="string"||!i.selector||e.push({n:r,selector:i.selector,...typeof i.label=="string"?{label:i.label}:{}})}return{type:"setMarkers",markers:e}}function Mn(t){if(typeof t.selector!="string"||!t.selector)return{type:"setTextEditing",selector:null};let e=De(t.runs);return t.runs!==void 0&&!e?null:e?{type:"setTextEditing",selector:t.selector,runs:e}:t.text===void 0||t.text===null?{type:"setTextEditing",selector:t.selector}:typeof t.text=="string"&&t.text.length<=se?{type:"setTextEditing",selector:t.selector,text:t.text}:null}function wt(t){let e=j(t);if(!e)return null;switch(e.type){case"setMode":return Dn.includes(e.mode)?{type:"setMode",mode:e.mode,...e.mode==="edit"&&e.sticky===!0?{sticky:!0}:{}}:null;case"setMarkers":return Tn(e);case"setSelection":return typeof e.selector=="string"&&e.selector?{type:"setSelection",selector:e.selector}:{type:"setSelection",selector:null};case"setPreviewStyles":return{type:"setPreviewStyles",css:typeof e.css=="string"?e.css:null};case"setPreviewAttributes":return{type:"setPreviewAttributes",attributes:An(e.attributes)};case"scrollTo":{let n=ke(e);return n?{type:"scrollTo",...n}:null}case"deckGo":{if(e.command==="next"||e.command==="prev")return{type:"deckGo",command:e.command};let n=w(e.index);return e.command==="goto"&&n!==null&&Number.isInteger(n)&&n>=0?{type:"deckGo",command:"goto",index:n}:null}case"motionGo":{if(e.command==="play"||e.command==="pause")return{type:"motionGo",command:e.command};let n=w(e.time);return e.command==="seek"&&n!==null&&n>=0?{type:"motionGo",command:"seek",time:n}:null}case"setTextEditing":return Mn(e);case"setDirectEdit":return{type:"setDirectEdit",enabled:e.enabled===!0};case"pointerLeft":return{type:"pointerLeft"};case"probePaint":return{type:"probePaint"};default:return null}}function An(t){let e=P(t);if(!e)return null;let n={};for(let[i,r]of Object.entries(e))Me.test(i)&&(r===null||typeof r=="string"&&r.length<=80)&&(n[i]=r);return n}var G="__mokunPickOverlay",_n=100,ie=class{constructor(e,n){m(this,"win",e);m(this,"send",n);m(this,"mode","none");m(this,"sticky",!1);m(this,"scrollTimer",0);m(this,"deckSig","");m(this,"isReady",!1);m(this,"observer");m(this,"text");m(this,"motion");m(this,"direct");m(this,"selection");this.observer=new MutationObserver(i=>{i.some(o=>!(o.type==="attributes"&&o.attributeName===D.stateAttribute))&&(this.selection.schedulePlace(),this.motion.watch())}),this.motion=new ne(e,i=>n({type:"motion",...i})),this.text=new U(e.document,(i,r,o)=>n({type:"textEdited",selector:i,text:r,...o?{runs:o}:{}}),i=>n({type:"textDone",selector:i}),i=>n({type:"textTyping",selector:i})),this.selection=new q(e,n,()=>this.direct.refresh()),this.direct=new te(e,{picking:()=>this.mode!=="none"&&!this.sticky,gestureStarted:()=>k(G),selections:()=>this.selection.selectors,editingText:()=>this.text.active,reselect:i=>{this.selection.selectors=i,this.selection.place()},send:n})}get held(){return this.mode!=="none"||this.selection.selectors.length>0}get keysHeld(){return this.selection.selectors.length>0||this.text.active?!0:this.mode!=="none"&&!this.sticky}start(){let{win:e}=this;bt(e),this.direct.start(),e.addEventListener("scroll",()=>this.onScroll(),{passive:!0}),e.addEventListener("resize",()=>this.selection.schedulePlace()),e.addEventListener("mousemove",i=>this.onMove(i),!0),e.addEventListener("mouseout",i=>{i.isTrusted&&i.relatedTarget===null&&k(G)});for(let i of["pointerdown","mousedown","pointerup","mouseup","click","dblclick"])e.addEventListener(i,r=>this.onPress(r),!0);for(let i of["touchstart","touchend"])e.addEventListener(i,r=>this.holdFromPage(r),!0);e.addEventListener("keydown",i=>this.onKey(i),!0);for(let i of["keyup","keypress"])e.addEventListener(i,r=>this.holdFromPage(r),!0);e.addEventListener("keydown",i=>this.onPageEscape(i)),e.document.addEventListener("slidechange",()=>this.reportDeck(),!0),e.addEventListener("message",i=>{if(i.source!==e.parent||e.parent===e)return;let r=i.data;r&&typeof r=="object"&&ce in r&&this.receive(r[ce])});let n=e.document;n.readyState==="loading"?n.addEventListener("DOMContentLoaded",()=>this.ready(),{once:!0}):this.ready()}receive(e){let n=wt(e);n&&this.apply(n)}apply(e){switch(e.type){case"setMode":this.setMode(e.mode,e.sticky===!0);return;case"setMarkers":Ke(e.markers,B);return;case"setSelection":this.selection.selectors=e.selector===null?[]:[e.selector],this.selection.forgetReport(),this.selection.place();return;case"setPreviewStyles":this.direct.clearPreview(),Ge(e.css);return;case"setDirectEdit":this.direct.setEnabled(e.enabled);return;case"probePaint":Et(this.win).then(n=>this.send({type:"paint",...n}));return;case"setPreviewAttributes":ze(e.attributes);return;case"scrollTo":this.win.scrollTo(e.x,e.y);return;case"deckGo":Se(this.win,e);return;case"motionGo":this.motion.go(e);return;case"setTextEditing":this.text.set(e.selector,e.text,e.runs);return;case"pointerLeft":k(G);return}}ready(){let{win:e}=this,n=e.document.documentElement;n&&this.observer.observe(n,{subtree:!0,childList:!0,attributes:!0,characterData:!0}),this.send({type:"ready",url:e.location.href,title:e.document.title,scroll:{x:e.scrollX,y:e.scrollY},viewport:{width:e.innerWidth,height:e.innerHeight}}),this.isReady=!0,this.reportDeck(),this.motion.watch()}reportDeck(){if(!this.isReady)return;let e=oe(this.win.document);if(!e)return;let n=`${e.index}/${e.total}`;n!==this.deckSig&&(this.deckSig=n,this.send({type:"deck",index:e.index,total:e.total}))}setMode(e,n=!1){this.mode=e,this.sticky=n&&e==="edit",this.direct.refresh();let i=this.win.document.documentElement;e==="none"?(k(G),i&&i.style.removeProperty("cursor")):i&&(this.sticky?i.style.removeProperty("cursor"):i.style.setProperty("cursor","crosshair","important"))}onScroll(){this.selection.schedulePlace(),!this.scrollTimer&&(this.scrollTimer=this.win.setTimeout(()=>{this.scrollTimer=0,this.send({type:"scroll",x:this.win.scrollX,y:this.win.scrollY})},_n))}onMove(e){!e.isTrusted||this.mode==="none"||X(G,pe(e.clientX,e.clientY,this.sticky),!0,B)}onPress(e){if(!(!e.isTrusted||e.button!==0)&&!this.direct.press(e)){if(this.text.owns(e)){this.holdFromPage(e);return}if(e.type==="dblclick"&&this.text.typeFromDoubleClick(e,this.selection.selectors[0])){e.preventDefault(),e.stopImmediatePropagation();return}if(this.mode==="none"){this.holdFromPage(e);return}e.preventDefault(),e.stopImmediatePropagation(),e.type==="click"&&this.pick(e.clientX,e.clientY,e.shiftKey||e.metaKey||e.ctrlKey)}}holdFromPage(e){e.isTrusted&&((e instanceof KeyboardEvent?!this.keysHeld:!this.held)||e instanceof KeyboardEvent&&e.key==="Escape"||(e.stopImmediatePropagation(),e instanceof MouseEvent&&!this.text.owns(e)&&e.preventDefault()))}pick(e,n,i){let r=this.mode;if(r==="none")return;let o=pe(e,n,this.sticky),s=!o||o.el===this.win.document.documentElement||o.el===this.win.document.body;if(this.sticky&&!i&&s){this.send({type:"deselected"});return}if(!o)return;let l=me(o.el);if(!l)return;let a=r==="edit"?Ue(o.el,l,this.win.document):null;if(a){this.send({type:"pickRefused",purpose:"edit",reason:a});return}let c=x(l.path),d=this.selection.selectors;if(r!=="comment"&&(i||this.sticky||d.length>0)&&(this.selection.selectors=i?qe(d,c):[c],this.selection.place(),this.selection.selectors.length===0))return;let u=this.selection.selectors.length>0&&r!=="comment"?Ye(this.selection.selectors):[],p=u[0]??{selector:c,element:l},h=i&&r!=="comment";!h&&!this.sticky&&this.setMode("none"),this.send(Je(r,p,u,h))}onKey(e){if(!e.isTrusted||this.direct.key(e))return;let n=Ce(e,this.win.navigator.platform,this.text.active);if(n){e.preventDefault(),e.stopImmediatePropagation(),this.send(n);return}let i=Oe(e,this.mode,this.text.active);i&&this.send({type:"pageKey",key:i});let r=this.mode!=="none"&&(!this.sticky||this.keysHeld);if(e.key!=="Escape"||!r){if(this.text.typeFromEnter(e))return;this.text.guardKey(e),this.holdFromPage(e);return}e.preventDefault(),e.stopImmediatePropagation(),this.sticky||this.setMode("none"),this.send({type:"escape"})}onPageEscape(e){!e.isTrusted||e.key!=="Escape"||this.mode!=="none"&&this.keysHeld||!this.text.owns(e)&&Ne(e)||this.send({type:"escape"})}};function Ln(t){let e=t.webkit?.messageHandlers?.[W];return e?t.top===t?n=>e.postMessage(n):null:t.parent&&t.parent!==t&&t.parent===t.top?n=>t.parent.postMessage({[W]:n},"*"):null}function xt(t){if(t.mokunDesignPreview)return null;let e=Ln(t);if(!e)return null;let n=new ie(t,e);return Object.defineProperty(t,W,{value:Object.freeze({receive:i=>n.receive(i)}),configurable:!1,writable:!1}),n.start(),n}xt(window);})();
"""#
// END GENERATED design-preview-agent

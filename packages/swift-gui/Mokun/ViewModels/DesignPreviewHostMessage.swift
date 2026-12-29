// DesignPreviewHostMessage.swift
// host → agent: what the Design preview tells the page agent (`window.mokunDesignPreview.receive`).

import CoreGraphics
import Foundation

/// host → agent.
enum DesignPreviewHostMessage: Equatable {
    /// `sticky`: the mode stays on after a pick (a plain click picks, empty page area deselects).
    case setMode(DesignPreviewMode, sticky: Bool = false)
    case setMarkers([DesignPreviewMarker])
    case setSelection(String?)
    /// Other elements a change to the selection also reaches, outlined beside it; empty clears them.
    case setAlsoChanged([String])
    case setPreviewStyles(String?)
    /// The unsaved `<html>` attribute tweaks (name → value, `nil` removes the attribute); `nil` restores them all.
    case setPreviewAttributes([String: String?]?)
    case scrollTo(CGPoint)
    /// Along with another page; the agent reports no scroll made this way.
    case scrollShare(Double)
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
        case .setAlsoChanged(let selectors):
            return DesignPreviewWire.message("setAlsoChanged", ["selectors": selectors])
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
        case .scrollShare(let share):
            return DesignPreviewWire.message("scrollTo", ["share": share])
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

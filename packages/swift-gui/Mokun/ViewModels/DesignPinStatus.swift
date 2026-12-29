// DesignPinStatus.swift
// What the comments sidebar says about a pin, read only from the pin's own
// fields: written down (note), handed to Mokun (sent) or closed (resolved).
// The tab a pin sits in follows the same fact. Nothing is stored or decided
// client-side.

import Foundation

enum DesignPinStatus: Equatable {
    /// Kept with the page's comments, not sent to Mokun yet.
    case note
    /// Sent to Mokun (`sentAt`), still open.
    case sent
    /// Sent, and the turn that carries it is generating now.
    case working
    /// Sent, and its message waits behind the turn that is running.
    case queued
    case resolved

    init(_ pin: DesignPin, working: Bool = false, queued: Bool = false) {
        if pin.resolved {
            self = .resolved
        } else if pin.sentAt == nil {
            self = .note
        } else {
            self = queued ? .queued : working ? .working : .sent
        }
    }

    var label: String {
        switch self {
        case .note: String(localized: "Note")
        case .sent: String(localized: "Sent")
        case .working: String(localized: "Mokun is working on this")
        case .queued: String(localized: "Waiting for Mokun to finish")
        case .resolved: String(localized: "Resolved")
        }
    }
}

/// The sidebar's two lists: pins still open, pins resolved.
enum DesignCommentsTab: Hashable {
    case open
    case done
}

extension DesignPins {
    /// Resolved pins, in the order the runtime keeps them.
    var resolvedPins: [DesignPin] { pins.filter(\.resolved) }

    func pins(in tab: DesignCommentsTab) -> [DesignPin] {
        tab == .open ? openPins : resolvedPins
    }
}

// App/MokunTiming.swift
// Durations that are not animations: how long feedback stays, how long input
// settles before work starts, how often the UI polls. Animations stay in
// `MokunMotion`, so Reduce Motion never has to know about these.

import Foundation

enum MokunTiming {
    /// The "Copied" checkmark and other confirmations that revert on their own.
    /// @provenance design — long enough to read, short enough not to hide the next copy.
    static let feedback: Duration = .milliseconds(1_500)
    /// A transient notice (toast, inline status) stays long enough to read a sentence.
    /// @provenance design
    static let noticeDwell: Duration = .seconds(6)
    /// An error banner that clears itself.
    /// @provenance design
    static let errorDwell: Duration = .seconds(8)
    /// Layout that must settle before it is measured (window resize, pane drag end).
    /// @provenance design
    static let layoutDebounce: Duration = .milliseconds(150)
    /// Typing in a search or filter field before the query is sent.
    /// @provenance design
    static let inputDebounce: Duration = .milliseconds(300)
    /// A settings edit before it is written back.
    /// @provenance design
    static let saveDebounce: Duration = .milliseconds(400)
    /// A panel that refreshes itself while visible.
    /// @provenance design
    static let pollInterval: Duration = .seconds(4)
}

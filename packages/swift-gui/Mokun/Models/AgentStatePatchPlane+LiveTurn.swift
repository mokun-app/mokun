// Models/AgentStatePatchPlane+LiveTurn.swift
// The `liveTurnDelta` applier; the merge itself is MokunGUIKit's `LiveTurnDelta`.

import Foundation
import MokunGUIKit

extension AgentStatePatchPlane {
    /// `null` drops the rail. A field that does not decode leaves the held value and is recorded
    /// for a resync; a delta that names no turn is ignored.
    static func applyLiveTurnDelta(_ presentation: inout LiveTurnPresentation?, _ value: Any) {
        if value is NSNull { presentation = nil; return }
        guard let delta = (value as? LiveTurnDelta) ?? (try? IpcJSON.decode(value) as LiveTurnDelta)
        else { return }
        if !delta.undecodableKeys.isEmpty { PatchDecodeFailures.record() }
        presentation = delta.applied(to: presentation)
    }
}

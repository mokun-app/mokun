// DesignPickCollecting.swift
// Collecting several elements of a design page into one reference: a Shift-,
// Cmd- or Ctrl-click adds the element to the page agent's selection (or takes
// it out) and the agent keeps its pick mode on; a plain click replaces the
// selection and ends the mode (`contracts/design-preview-agent.json`). The
// agent says which of the two happened (`picked.collecting`). The Design
// preview's select mode and the chat Canvas share this rule and the chip that
// shows the collection.

import Foundation

enum DesignPickCollecting {
    /// Whether this `picked` leaves the agent's mode on (the user is still collecting).
    /// A comment pins one element and never collects.
    static func keepsMode(_ pick: DesignPreviewPick) -> Bool {
        pick.purpose != DesignPreviewMode.comment.rawValue && pick.collecting
    }
}

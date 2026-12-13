// Chat/SubAgentDetailView.swift
// Sub-agent details as a shell dialog (`ShellModal.subAgent`) — the fallback
// when no inspector is on screen to host the same content (`SubAgentDetailBody`).

import SwiftUI

struct SubAgentDetailView: View {
    let startMessageId: String
    let onClose: () -> Void

    var body: some View {
        SubAgentDetailBody(startMessageId: startMessageId, metrics: .dialog)
            .overlay(alignment: .topTrailing) { ShellModalCloseButton(action: onClose) }
    }
}

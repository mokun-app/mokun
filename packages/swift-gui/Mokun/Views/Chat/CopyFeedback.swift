// Chat/CopyFeedback.swift
// The one "copied" confirmation: a flag that a copy action sets and that resets
// itself after `MokunTiming.feedback`. The reset belongs to the view's task, so
// it is cancelled when the view goes away and never outlives it.

import SwiftUI

extension View {
    /// Resets `isCopied` back to false `MokunTiming.feedback` after it turns true.
    func copyFeedback(_ isCopied: Binding<Bool>) -> some View {
        task(id: isCopied.wrappedValue) {
            guard isCopied.wrappedValue else { return }
            try? await Task.sleep(for: MokunTiming.feedback)
            guard !Task.isCancelled else { return }
            isCopied.wrappedValue = false
        }
    }
}

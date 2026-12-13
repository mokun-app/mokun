// Chat/ComposerSendState.swift
// The trailing slot of the composer bar: what the primary button is and
// whether a labelled Queue pill sits beside it. One pure mapping from the
// run state, so the button never has to decide.

struct ComposerSendState: Equatable {
    enum Primary: Equatable {
        /// Nothing to send (or no runtime): the dimmed arrow.
        case sendDisabled
        /// A sendable draft: the apricot arrow.
        case send
        /// A turn is running: Stop.
        case stop
        /// Stop was pressed and the runtime has not confirmed yet: a spinner.
        case stopping
    }

    let primary: Primary
    /// A turn is running and the draft is sendable: Return queues it.
    let showsQueue: Bool

    init(primary: Primary, showsQueue: Bool) {
        self.primary = primary
        self.showsQueue = showsQueue
    }

    init(isGenerating: Bool, isStopping: Bool, canSend: Bool) {
        if isStopping {
            primary = .stopping
        } else if isGenerating {
            primary = .stop
        } else {
            primary = canSend ? .send : .sendDisabled
        }
        showsQueue = isGenerating && !isStopping && canSend
    }
}

import CoreGraphics
import Foundation

// The decisions behind the empty Chat / Code conversation: when its hand-over to the first turn plays,
// where the composer stands before it, and which starters sit under it. Pure, so tests call them directly.

/// What the stage knows about its conversation: enough to tell the first send from a switch.
struct EmptyStageSnapshot: Equatable {
    var sessionId: String?
    var isEmpty: Bool
    /// The opening turn of this conversation is under way (a user row and a running or just-sent turn).
    var firstTurnInFlight: Bool
}

enum EmptyStageTransition {
    /// The hand-over plays only when the conversation that was empty gets its first turn. Another chat arriving,
    /// a new chat, or a stored transcript loading into the open one change `isEmpty` too but are plain cuts.
    /// A new chat may get its id with its first send, so a missing previous id matches.
    static func plays(from previous: EmptyStageSnapshot?, to current: EmptyStageSnapshot) -> Bool {
        guard let previous, previous.isEmpty, !current.isEmpty, current.firstTurnInFlight else { return false }
        return previous.sessionId == nil || previous.sessionId == current.sessionId
    }

    /// The transcript row count that still counts as an opening turn (user row, answer, a tool row).
    static let firstTurnMessageLimit = 3

    static func firstTurnInFlight(
        hasUserMessage: Bool,
        messageCount: Int,
        generating: Bool,
        lastIsUserMessage: Bool
    ) -> Bool {
        hasUserMessage && messageCount <= firstTurnMessageLimit && (generating || lastIsUserMessage)
    }
}

enum EmptyStagePlacement {
    /// Where the composer's centre stands, as a share of the chat column's height above the terminal: the upper
    /// third, so the greeting has room above it and the starters sit under it. @provenance design
    static let centerRatio: CGFloat = 0.36
    /// Room the greeting needs above the composer group when the window is short. @provenance design
    static let headroom: CGFloat = 96
    /// Space between the greeting and the composer group. @provenance design
    static let headlineGap: CGFloat = 24
    /// What a greeting that wraps to more lines than the floor allows leaves above it. @provenance design
    static let headlineTopMargin: CGFloat = 16
    /// The space under the composer group inside the column; the column's bottom edge is the group's slot
    /// bottom plus this. @provenance design
    static let columnBottomInset: CGFloat = 12

    /// How far up the composer group moves from its bottom slot so the composer's centre stands at `centerRatio`
    /// of the column. `groupTop` is the unshifted slot's top edge in the column's space, `composerTop` and
    /// `composerHeight` place the composer inside the group, and the column ends `columnBottomInset` below the slot.
    /// A greeting taller than the floor (a narrow column wraps it) keeps its own full height above the group.
    static func offset(
        groupTop: CGFloat, groupHeight: CGFloat, composerTop: CGFloat, composerHeight: CGFloat, headlineHeight: CGFloat = 0
    ) -> CGFloat {
        let columnHeight = groupTop + groupHeight + columnBottomInset
        let room = max(headroom, headlineHeight + headlineGap + headlineTopMargin)
        let wanted = max(room, columnHeight * centerRatio - composerTop - composerHeight / 2)
        return min(0, wanted - groupTop)
    }
}

enum EmptyStarters {
    /// The pills of an empty conversation. A Chat in a project shows the project's newest files, the rest the
    /// surface's own starters; with no files the generic ones stay.
    static func resolve(surface: MokunSurfaceMode, projectFiles: [ProjectArtifactEntry]) -> [EmptyStarter] {
        if surface == .chat, !projectFiles.isEmpty {
            return ProjectHomeGlance.recentFiles(of: projectFiles).map(EmptyStarter.projectFile)
        }
        return surface.capabilities.emptyStarters
    }
}

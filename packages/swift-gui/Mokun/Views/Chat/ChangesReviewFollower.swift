import SwiftUI

/// Tells the review beside the chat which changes are the chat's newest, once their turn is over.
struct ChangesReviewFollower: ViewModifier {
    let timeline: ChatTimelineViewModel
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChangesReviewStore.self) private var changes: ChangesReviewStore?

    private struct Moment: Equatable {
        let blocks: Int
        let generating: Bool
    }

    func body(content: Content) -> some View {
        let moment = Moment(
            blocks: timeline.cachedBlocksVersion, generating: apiService.chromeState?.generating ?? false
        )
        content.onChange(of: moment, initial: true) { _, now in
            guard !now.generating, let answer = Self.latestChange(in: timeline.cachedBlocks),
                  let summary = answer.filesChanged else { return }
            changes?.noteLatest(turn: answer.changeTurn, summary: summary, in: timeline.cachedBlocksSessionId) {
                let model = DiffApplyViewModel()
                model.configure(
                    checkpointRunId: answer.precedingUserMessage?.checkpointRunId,
                    seedPreviews: answer.diffPreviews,
                    hydrationSources: answer.diffHydrationSources
                )
                return model
            }
        }
    }

    static func latestChange(in blocks: [ChatTimelineItem]) -> AssistantMessagePresentation? {
        for case .assistant(let answer) in blocks.reversed() where answer.filesChanged != nil { return answer }
        return nil
    }
}

extension AssistantMessagePresentation {
    /// Names the turn whose changes this answer lists.
    var changeTurn: String { precedingUserMessage?.checkpointRunId?.nilIfEmpty ?? message.id }
}

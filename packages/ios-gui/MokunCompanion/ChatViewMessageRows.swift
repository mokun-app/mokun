import MokunGUIKit
import SwiftUI

// MARK: - Message row (Mac AssistantRow / UserRow port)

struct MessageRow: View {
    let message: ChatMessage
    let proseSize: CGFloat
    /// The one turn whose plan card is answerable (`PlanApprovalVisibility`).
    var planApprovalMessageId: String?
    /// Whole bodies of messages the wire cut to a preview.
    @ObservedObject var fullText: FullMessageTextStore
    /// The icon row under a finished answer; nil for the streaming one.
    var actions: MessageActions?
    /// Puts one file of the turn back; nil where nothing can be undone (no checkpoint, or a run is writing).
    var onRevertFile: ((TurnFilesChangedFile) -> Void)?
    /// Opens the turn's activity sheet; with it the turn shows as one activity line, without it as the rail.
    var onOpenActivity: (() -> Void)?
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.proseFace) private var proseFace

    private var isUser: Bool { message.role == "user" }

    var body: some View {
        if let checkpoint = message.compaction {
            CompactionDividerRow(title: message.text ?? "", checkpoint: checkpoint)
        } else if let draft = message.emailDraft {
            EmailDraftCard(messageId: message.id, draft: draft, proseSize: proseSize)
        } else if isUser {
            userRow
        } else {
            assistantRow
        }
    }

    /// Right-aligned bubble, one flat muted fill as the Mac's user message, one small tail corner. User text is plain (single inline
    /// markdown pass), not full blocks.
    private var userRow: some View {
        HStack {
            Spacer(minLength: CompanionSpace.s48)
            VStack(alignment: .trailing, spacing: CompanionSpace.s6) {
                let chips = message.attachmentChips
                if !chips.isEmpty {
                    SentAttachmentChips(chips: chips)
                }
                let body = fullText.displayText(for: message)
                if !body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    // The answer's body size below it, so a question never reads a step smaller or larger.
                    let size = proseFace.bodyPoints(chatPoints: proseSize)
                    Text(MarkdownInline.render(body, base: size, typeSize: typeSize))
                        .companionFont(CompanionTheme.chrome(size))
                        .foregroundStyle(CompanionTheme.ink)
                        .multilineTextAlignment(.leading)
                        .padding(.horizontal, CompanionSpace.s14)
                        .padding(.vertical, CompanionSpace.s10)
                        .background(
                            userBubbleShape.fill(CompanionTheme.panelMuted)
                        )
                        .textSelection(.enabled)
                }
                if fullText.isPreview(message) {
                    DeferredTextFooter(messageId: message.id, store: fullText)
                }
            }
        }
        .padding(.top, CompanionSpace.s12)
        .padding(.bottom, CompanionSpace.s4)
    }

    private var userBubbleShape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: CompanionRadius.composer,
            bottomLeadingRadius: CompanionRadius.composer,
            bottomTrailingRadius: CompanionRadius.segment,
            topTrailingRadius: CompanionRadius.composer,
            style: .continuous)
    }

    private var railSteps: [TurnStepSnapshot]? { finishedRailSteps(of: message, fullText: fullText) }

    /// Left-aligned, no bubble, full block markdown — Mac AssistantRow style.
    /// The turn's one rail row (thoughts folded in) shows above the answer.
    private var assistantRow: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            // A turn of thoughts alone opens in place: a sheet for one thought is too much.
            if let railSteps, let onOpenActivity,
               let summary = TurnActivitySummary.of(railSteps, groups: message.turnPresentation?.groups ?? []),
               summary.toolRows > 0 {
                TurnActivityLine(summary: summary, open: onOpenActivity)
            } else if let railSteps {
                TurnSegmentedTimeline(
                    steps: railSteps, groups: message.turnPresentation?.groups ?? [],
                    mode: .chat, isLive: false, proseSize: proseSize
                )
                .environment(\.requestRailBodies, fullText.bodiesRequest(for: message.turnPresentation))
            }
            // The runtime numbers the markers and carries their sources on the answer.
            MarkdownView(
                text: CitationMarkers.linked(
                    fullText.displayText(for: message),
                    urls: (message.citations ?? []).map { $0.webURL?.absoluteString }
                ),
                proseSize: proseSize
            )
            if fullText.isPreview(message) {
                DeferredTextFooter(messageId: message.id, store: fullText)
            }
            if let openWork = message.openWorkCard {
                OpenWorkCardView(card: openWork, proseSize: proseSize)
            }
            if let citations = message.citations, !citations.isEmpty {
                AnswerSourceChips(citations: citations)
            }
            if let actions { MessageActionRow(actions: actions) }
            if let filesChanged = message.turnPresentation?.filesChanged
                ?? buildFilesChangedSummary(from: message.turnPresentation?.steps ?? []),
               !filesChanged.files.isEmpty {
                TurnFilesChangedReadOnlyCard(summary: filesChanged, proseSize: proseSize, onRevert: onRevertFile)
                    .padding(.top, CompanionSpace.s4)
            }
            if message.planApproval == true, message.id == planApprovalMessageId {
                PlanApprovalCard(messageId: message.id)
                    .padding(.top, CompanionSpace.s4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, CompanionSpace.s8)
        .padding(.bottom, CompanionSpace.s4)
    }
}

/// A finished turn's rail rebuilt from `turnPresentation.steps` (thinking, tools, mid-turn narration);
/// the final answer is the message's own prose, not a step.
@MainActor
func finishedRailSteps(of message: ChatMessage, fullText: FullMessageTextStore) -> [TurnStepSnapshot]? {
    if let turn = message.turnPresentation, !turn.steps.isEmpty {
        return RailNarration.railSteps(fullText.steps(turn.steps, turnId: turn.turnId), ownId: message.id)
    }
    return legacyReasoningSteps(message.reasoning, messageId: message.id)
}

/// Under a preview-only row: fetch the rest of the message, with progress and a retry.
struct DeferredTextFooter: View {
    let messageId: String
    @ObservedObject var store: FullMessageTextStore

    var body: some View {
        switch store.states[messageId] {
        case .loading:
            HStack(spacing: CompanionSpace.s6) {
                ProgressView().controlSize(.small)
                Text("Loading full message…")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        case .failed:
            VStack(alignment: .trailing, spacing: CompanionSpace.s4) {
                Text("The full message could not be loaded.")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                    .foregroundStyle(CompanionTheme.danger)
                fetchButton(String(localized: "Retry"))
            }
        case .loaded, nil:
            fetchButton(String(localized: "Show full message"))
        }
    }

    private func fetchButton(_ title: String) -> some View {
        Button {
            Haptics.selection()
            Task { await store.load(messageId) }
        } label: {
            Text(title)
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                .padding(.horizontal, CompanionSpace.s10)
                .padding(.vertical, CompanionSpace.s6)
                .background(Capsule().fill(CompanionTheme.chromeFill))
                .foregroundStyle(CompanionTheme.ink)
        }
        .buttonStyle(.plain)
    }
}

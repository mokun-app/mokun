import SwiftUI

/// One step of a merged row that has a body to open: its own message and expand kind.
struct TurnMemberBody: Identifiable {
    let step: TurnStepSnapshot
    let message: ChatMessage?
    let expandKind: TurnToolExpandKind

    var id: String { step.id }
}

/// The transcript's tool-result messages by call id, the last one winning. Built once per rail render so a
/// row finds its message without scanning the transcript.
struct ToolMessageIndex {
    private let byCallId: [String: ChatMessage]

    init(_ messages: [ChatMessage]) {
        var index: [String: ChatMessage] = [:]
        for message in messages {
            if let callId = message.toolCallId, !callId.isEmpty { index[callId] = message }
        }
        byCallId = index
    }

    func message(for step: TurnStepSnapshot) -> ChatMessage? {
        guard let callId = step.toolCallId, !callId.isEmpty else { return nil }
        return byCallId[callId]
    }
}

private struct ToolMessageIndexKey: EnvironmentKey {
    static let defaultValue = ToolMessageIndex([])
}

extension EnvironmentValues {
    var toolMessageIndex: ToolMessageIndex {
        get { self[ToolMessageIndexKey.self] }
        set { self[ToolMessageIndexKey.self] = newValue }
    }
}

/// The members of a merged row that have a body, in order. A single step has none: it opens
/// with its own.
func resolveTurnMemberBodies(_ members: [TurnStepSnapshot], index: ToolMessageIndex) -> [TurnMemberBody] {
    guard members.count > 1 else { return [] }
    return resolveStepBodies(members, index: index)
}

/// The steps that have a body to open, in order — a merged row's members or a run round's steps.
func resolveStepBodies(_ steps: [TurnStepSnapshot], index: ToolMessageIndex) -> [TurnMemberBody] {
    steps.compactMap { step in
        let message = index.message(for: step)
        let kind = resolveTurnToolExpandKind(
            step: step, message: message, collapsed: turnToolFinishedCollapsedDetail(step: step)
        )
        return kind == .none ? nil : TurnMemberBody(step: step, message: message, expandKind: kind)
    }
}

/// Every member body of a merged row; with several, each opens under a line naming its target.
struct TurnMemberBodies: View {
    let bodies: [TurnMemberBody]

    var body: some View {
        ForEach(bodies) { member in
            VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                if bodies.count > 1 {
                    Text(target(of: member.step))
                        .companionFont(MokunType.railDetail)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                TurnToolStepDetail(step: member.step, message: member.message, expandKind: member.expandKind)
            }
        }
    }

    private func target(of step: TurnStepSnapshot) -> String {
        let subtitle = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return subtitle.isEmpty ? step.displayTitle : subtitle
    }
}

/// Thoughts a tool / agent / run row carries, drawn as a thought: the standalone thought row's
/// glyph and label as one header, then each text in order. `showsGlyph` is off where the row
/// already paints the glyph in its own gutter.
struct TurnCarriedThoughts: View {
    let texts: [String]
    var showsGlyph = true

    var body: some View {
        if !texts.isEmpty {
            VStack(alignment: .leading, spacing: CompanionSpace.s6) {
                HStack(alignment: .center, spacing: CompanionSpace.s6) {
                    if showsGlyph {
                        Image(systemName: "brain")
                            .companionFont(MokunType.railGlyph)
                            .foregroundStyle(MokunTheme.inkMuted)
                            .accessibilityHidden(true)
                    }
                    Text("Thought")
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                VStack(alignment: .leading, spacing: CompanionSpace.s6) {
                    ForEach(Array(texts.enumerated()), id: \.offset) { _, text in
                        TurnThinkingExpandedDetail(reasoning: text)
                    }
                }
                .railGlyphIndent(showsGlyph ? CompanionSpace.s6 : nil)
            }
        }
    }
}

struct TurnThinkingExpandedDetail: View {
    let reasoning: String
    @Environment(\.chatTextScale) private var chatTextScale

    var body: some View {
        // A thought reads as a note in the rail's own face and size, not as answer prose.
        MarkdownView(text: reasoning, proseSize: MokunType.railTitleSize * chatTextScale, thought: true)
            .foregroundStyle(MokunTheme.railInk)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, CompanionSpace.s2)
            .padding(.bottom, CompanionSpace.s4)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct TurnToolStepDetail: View {
    let step: TurnStepSnapshot
    let message: ChatMessage?
    let expandKind: TurnToolExpandKind
    @EnvironmentObject private var api: CompanionAPI
    @State private var fullOutput: String?
    @State private var fullFailure: String?
    @State private var loadingFull = false
    @State private var loadFailed = false

    private var text: String { message?.text ?? "" }
    private var toolName: String? { step.toolName ?? message?.toolName }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            switch expandKind {
            case .detail(let detail):
                StepDetailBody(
                    detail: detail, fullOutput: fullOutput, fullFailure: fullFailure,
                    isLoadingFull: loadingFull, loadFailed: loadFailed, onShowAll: { Task { await loadFull() } }
                )
                .task(id: detail.failureTruncated == true) {
                    if detail.failureTruncated == true { await loadFull() }
                }
            case .diff:
                if let preview = ToolDiffPreviewData.parse(
                    toolName: toolName, text: text, structuredDiff: message?.presentation?.diff
                ) {
                    ToolDiffPreview(preview: preview, showsChromeHeader: false)
                }
            case .web:
                if let preview = ToolWebPreviewData.resolve(toolName: toolName, citations: message?.citations) {
                    ToolWebPreview(preview: preview, showsChromeHeader: false)
                }
            case .none:
                EmptyView()
            }
        }
        .padding(.top, CompanionSpace.s2)
    }

    private func loadFull() async {
        guard !loadingFull, let message, let sessionId = api.displayedSessionId else { return }
        loadingFull = true
        defer { loadingFull = false }
        guard let full = await api.fetchFullStepBodies(sessionId: sessionId, messageId: message.id),
              full.output != nil || full.failure != nil
        else {
            loadFailed = true
            return
        }
        loadFailed = false
        if let output = full.output { fullOutput = output }
        if let failure = full.failure { fullFailure = failure }
    }
}

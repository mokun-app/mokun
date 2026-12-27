import MokunGUIKit
import SwiftUI

// MARK: - Finished turn (turnPresentation)

#Preview("Finished turn") {
    let user = PreviewFixtures.sampleUserMessage()
    let assistant = PreviewFixtures.sampleFinishedAssistantMessage()
    let appState = MokunAppState()

    ScrollView {
        VStack(alignment: .leading, spacing: 14) {
            UserRow(
                presentation: UserMessagePresentation(
                    message: user,
                    footerTimestamp: "just now"
                )
            )
            ConversationTurnChrome(
                stepCount: assistant.turnPresentation?.steps.count ?? 0,
                summary: assistant.turnPresentation?.collapseSummary ?? "Thought · Answer",
                isLive: false,
                steps: assistant.turnPresentation?.steps ?? [],
                mode: .chat
            ) {
                AssistantRow(
                    presentation: AssistantMessagePresentation(
                        message: assistant,
                        precedingUserMessage: user,
                        citations: [],
                        markdownText: assistant.text,
                        copyText: assistant.text,
                        footerTimestamp: "just now",
                        isLatestInSession: true
                    ),
                    showsActionsFooter: true,
                    hidesReasoningChrome: true
                )
            }
        }
        .padding(16)
    }
    .frame(width: 560, height: 420)
    .background(MokunTheme.windowBackground)
    .environment(appState)
}

// MARK: - Live streaming row

#Preview("Live streaming row") {
    let steps = PreviewFixtures.sampleLiveTurnSteps()
    ConversationTurnChrome(
        stepCount: steps.count,
        summary: "Thought · Reading…",
        isLive: true,
        steps: steps,
        liveStatus: .activeTool(name: "read_file", label: "Reading"),
        mode: .chat,
        submitTopic: .explain,
        liveStreamingSlot: {
            Text("Streaming the answer into the live slot…")
                .font(MokunTheme.proseFont(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 4)
        }
    ) {
        EmptyView()
    }
    .frame(width: 560)
    .padding()
    .background(MokunTheme.windowBackground)
}

// MARK: - Session list row

#Preview("Session list row") {
    @Previewable @State var renameText = ""
    SessionListRow(
        session: PreviewFixtures.sampleSessionSummary(),
        isSelected: true,
        status: .needsApproval,
        isRenaming: false,
        renameText: $renameText,
        onTap: {},
        onRenameCommit: {},
        onRenameCancel: {},
        onRenameStart: {},
        onDelete: {}
    )
    .frame(width: 280)
    .padding(8)
    .background(MokunTheme.panelBackground)
}

// MARK: - Composer toolbar

#Preview("Composer toolbar") {
    let state = try? PreviewFixtures.decodeAgentState()

    ChatInputToolbar(
        mode: .chat,
        status: state.map(ComposerStatus.init),
        isConnected: true,
        isGenerating: false,
        isStoppingLocally: false,
        canSend: true,
        isRecording: false,
        chatThinkingMode: "auto",
        isSavingThinkingMode: false,
        thinkingCapabilities: .unknown,
        chatMcpServers: [],
        isSavingChatMcpServers: false,
        composerMcpServers: [],
        composerSkills: [],
        showTokenCounts: true,
        onAttach: {},
        onPickWorkingFolder: {},
        onToggleDictation: {},
        onStop: {},
        onSend: {},
        onSetThinkingMode: { _ in },
        onToggleMcpServer: { _ in },
        onInvokeSkill: { _ in },
        onOpenMcpSettings: {},
        onOpenSkillsSettings: {}
    )
    .environment(MokunAppState())
    .environment(MokunAPIService.shared)
    .padding(12)
    .frame(width: 640)
    .background(MokunTheme.panelBackground)
}

// MARK: - Composer queue (state.json `composerQueue` + Swift-built rows)

#Preview("Composer queue") {
    let fixtureQueue = (try? PreviewFixtures.decodeAgentState().composerQueue) ?? []
    let queue = fixtureQueue + [
        ComposerQueueItem(id: "cq_preview_steer", text: "Use the existing date helper instead.", steer: true),
        ComposerQueueItem(id: "cq_preview_file", text: "Check this log too", documentAttachmentIds: ["att_log"])
    ]
    ComposerDockQueue(queue: queue, model: ComposerQueueViewModel())
        .environment(MokunAPIService.shared)
        .environment(MokunAppState())
        .padding(12)
        .frame(width: 640)
        .background(MokunTheme.panelBackground)
}

// MARK: - Email draft card (`presentation.emailDraft` wire shape, invented content)

#Preview("Email draft card") {
    let wire = #"""
    {"kind":"tool","phase":"completed","title":"Drafted an email","summary":"","icon":"document",
     "emailDraft":{"to":["legal@example.com"],"cc":[],"bcc":[],
     "subject":"Capacity estimate for the Q3 rollout",
     "body":"Hello team,\n\nCould you review the attached capacity estimate before Friday?\n\nThanks,\nAda",
     "mailtoUrl":"mailto:legal@example.com?subject=Capacity%20estimate%20for%20the%20Q3%20rollout"}}
    """#
    let draft = (try? JSONDecoder().decode(MessagePresentation.self, from: Data(wire.utf8)))?.emailDraft
    if let draft {
        EmailDraftCard(messageId: "msg_preview_email", draft: draft)
            .environment(MokunAPIService.shared)
            .frame(width: 640)
            .background(MokunTheme.windowBackground)
    }
}

// MARK: - Follow-up chips (`presentation.followUps` wire shape, invented content)

#Preview("Follow-up chips") {
    let wire = #"""
    {"kind":"tool","phase":"completed","title":"Suggested follow-ups","summary":"","icon":"tool",
     "followUps":{"suggestions":["Zeig mir ein Beispiel","Wie unterscheidet sich das von der Variante B?","Fasse es in drei Sätzen zusammen","Was ist der nächste Schritt?"]}}
    """#
    let followUps = (try? JSONDecoder().decode(MessagePresentation.self, from: Data(wire.utf8)))?.followUps
    if let followUps {
        FollowUpChipsFlow(suggestions: followUps.suggestions) { _ in }
            .padding(.horizontal, ChatGutter.rowHorizontal)
            .frame(width: 640)
            .background(MokunTheme.windowBackground)
    }
}

// MARK: - Places map card (`presentation.places` wire shape, invented content)

#Preview("Places map card") {
    let wire = #"""
    {"kind":"tool","phase":"completed","title":"Showed places","summary":"","icon":"tool",
     "places":{"title":"Cafés in Kreuzberg","region":"Berlin, Germany","places":[
       {"name":"Café Beispiel","address":"Musterstraße 1, 10999 Berlin","note":"Ruhig, guter Filterkaffee",
        "searchQuery":"Café Beispiel, Musterstraße 1, 10999 Berlin, Berlin, Germany",
        "appleMapsUrl":"https://maps.apple.com/?q=Caf%C3%A9%20Beispiel&address=Musterstra%C3%9Fe%201%2C%2010999%20Berlin",
        "googleMapsUrl":"https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Beispiel%2C%20Musterstra%C3%9Fe%201"},
       {"name":"Rösterei Muster","address":"Beispielweg 12, 10997 Berlin","note":"Eigene Röstung, Sitzplätze am Fenster",
        "searchQuery":"Rösterei Muster, Beispielweg 12, 10997 Berlin, Berlin, Germany",
        "appleMapsUrl":"https://maps.apple.com/?q=R%C3%B6sterei%20Muster","googleMapsUrl":"https://www.google.com/maps/search/?api=1&query=R%C3%B6sterei%20Muster"},
       {"name":"Bäckerei Probe","note":"Frühstück ab 7 Uhr",
        "searchQuery":"Bäckerei Probe, Berlin, Germany",
        "appleMapsUrl":"https://maps.apple.com/?q=B%C3%A4ckerei%20Probe","googleMapsUrl":"https://www.google.com/maps/search/?api=1&query=B%C3%A4ckerei%20Probe"}]}}
    """#
    let places = (try? JSONDecoder().decode(MessagePresentation.self, from: Data(wire.utf8)))?.places
    if let places {
        // Fixed coordinates: the preview needs no network search.
        let fixed: [String: PlaceCoordinate] = [
            "Café Beispiel": PlaceCoordinate(latitude: 52.4990, longitude: 13.4180),
            "Rösterei Muster": PlaceCoordinate(latitude: 52.5012, longitude: 13.4310),
            "Bäckerei Probe": PlaceCoordinate(latitude: 52.4948, longitude: 13.4235)
        ]
        let model = PlacesMapModel(places: places.places, cache: PlaceCoordinateCache()) { query, _ in
            fixed.first { query.hasPrefix($0.key) }.map { .found($0.value) } ?? .notFound
        }
        PlacesMapCard(messageId: "msg_preview_places", places: places, model: model)
            .frame(width: 640)
            .background(MokunTheme.windowBackground)
    }
}

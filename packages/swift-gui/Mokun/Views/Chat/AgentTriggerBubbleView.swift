// Chat/AgentTriggerBubbleView.swift
// The first message of an agent run chat: "TRIGGER" over a bubble that says what
// started the run, with a link to the agent's instruction.

import MokunGUIKit
import SwiftUI

struct AgentTriggerBubbleView: View {
    let origin: SessionRunOrigin
    let messageText: String
    let startedAt: Date

    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.proseFace) private var proseFace
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var model: AgentTriggerBubbleModel

    init(origin: SessionRunOrigin, messageText: String, startedAt: Date, model: AgentTriggerBubbleModel = AgentTriggerBubbleModel()) {
        self.origin = origin
        self.messageText = messageText
        self.startedAt = startedAt
        _model = State(initialValue: model)
    }

    private var bubble: AgentTriggerBubble {
        AgentTriggerBubble.make(origin: origin, messageText: messageText, startedAt: startedAt, agent: model.agent)
    }

    var body: some View {
        HStack(alignment: .top) {
            Spacer(minLength: 80)
            VStack(alignment: .trailing, spacing: 6) {
                Text("Trigger")
                    .mokunSectionLabel()
                    .italic()
                    .padding(.trailing, 4)

                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    MokunSymbolImage(name: bubble.systemImage, pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.accent)
                        .accessibilityHidden(true)
                    Text(bubble.text)
                        .font(MokunTheme.bodyFont(fontSize, face: proseFace))
                        .foregroundStyle(MokunTheme.ink)
                        .lineSpacing(fontSize * 0.38)
                        .textSelection(.enabled)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .fill(MokunTheme.panelBackground)
                        .overlay(
                            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                        )
                )

                Button { appState.openAgents(.edit(name: origin.agent)) } label: {
                    Text("View @\(origin.agent)'s instruction")
                        .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                        .foregroundStyle(MokunTheme.accent)
                }
                .buttonStyle(.plain)
                .padding(.trailing, 4)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 14)
        .padding(.bottom, 16)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Trigger")
        .accessibilityValue(bubble.text)
        .task(id: origin.agent) { await model.load(agentName: origin.agent, api: apiService) }
    }
}

/// Strip at the top of a chat that an agent's editor started: what kind of run it is and the way back.
struct AgentRunNoticeView: View {
    let banner: AgentRunBanner
    let onBack: () -> Void

    private var text: String {
        switch banner.kind {
        case .dryRun:
            String(localized: "Dry run of \(banner.title) · built-in writes were only listed · tools of connected apps ran only where you chose Run for real")
        case .testRun:
            String(localized: "Test run of \(banner.title)")
        }
    }

    var body: some View {
        MokunNoticeCard(
            tone: .info,
            systemImage: banner.kind == .dryRun ? "eye" : "play.circle",
            content: { MokunNoticeText(text).lineLimit(2) },
            trailing: {
                Button("Back to editor", action: onBack)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        )
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .accessibilityElement(children: .contain)
    }
}

/// Reads what the banner needs from the app; shows nothing for a chat the user started.
struct AgentRunNoticeHost: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    private var banner: AgentRunBanner? {
        let page = appState.agentsPage?.model
        let handle = apiService.displayedRunOrigin?.agent
        return AgentRunBanner.make(
            origin: apiService.displayedRunOrigin,
            title: handle.flatMap { page?.title(ofAgent: $0) }
        )
    }

    var body: some View {
        if let banner {
            AgentRunNoticeView(banner: banner) { appState.openAgents(.edit(name: banner.agent)) }
        }
    }
}

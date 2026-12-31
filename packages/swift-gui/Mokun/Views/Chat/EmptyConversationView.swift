import SwiftUI

// The empty Chat / Code conversation: no card of its own, the composer stands centred with a greeting
// above it and one row of starters below. `EmptyStageSlot` dresses the composer group that the chat
// column already owns, so it is the same composer before and after the first send.

/// Space the stage's coordinates are measured in (the chat column).
enum EmptyStageSpace {
    static let name = "chatColumn"
}

/// Space the composer group's own children are measured in: a frame in it does not move with the group's lift.
enum EmptyStageGroupSpace {
    static let name = "composerGroup"
}

private struct EmptyStageMetrics: Equatable {
    var top: CGFloat = 0
    var height: CGFloat = 0
}

extension View {
    /// Reports the composer proper inside the group, so the stage centres it and not the perch or strip above it.
    /// Its frame is in the group's own space, which the lift does not move.
    func emptyStageComposer(frame: Binding<CGRect>) -> some View {
        onGeometryChange(for: CGRect.self) { $0.frame(in: .named(EmptyStageGroupSpace.name)) } action: { frame.wrappedValue = $0 }
    }

    /// The composer group of the chat column. While `isEmpty` it moves up so the composer stands in the column's upper third,
    /// with the greeting above and the starters below; `plays` lets the hand-over to the first turn animate.
    func emptyStageSlot(mode: MokunSurfaceMode, incognito: Bool, isEmpty: Bool, plays: Bool, composer: CGRect) -> some View {
        modifier(EmptyStageSlot(mode: mode, incognito: incognito, isEmpty: isEmpty, plays: plays, composer: composer))
    }
}

private struct EmptyStageSlot: ViewModifier {
    let mode: MokunSurfaceMode
    let incognito: Bool
    let isEmpty: Bool
    let plays: Bool
    let composer: CGRect

    @State private var metrics = EmptyStageMetrics()
    @State private var headlineHeight: CGFloat = 0
    /// The lift the composer had while the stage was empty: the greeting and starters stay there as they leave,
    /// while the composer glides down to its slot.
    @State private var pinnedLift: CGFloat = 0
    /// Counts the times the stage came back, so each one draws its own greeting.
    @State private var epoch = 0

    func body(content: Content) -> some View {
        // Without a reported composer (the sleeping-workspace bar stands there) the whole group is the target.
        let composer = composer.height > 0 ? composer : CGRect(x: 0, y: 0, width: 0, height: metrics.height)
        let lift = isEmpty
            ? EmptyStagePlacement.offset(
                groupTop: metrics.top, groupHeight: metrics.height,
                composerTop: composer.minY, composerHeight: composer.height, headlineHeight: headlineHeight
            )
            : pinnedLift
        content
            // Only the position glides: what happens inside the composer on the same send keeps its own timing.
            .transaction(value: isEmpty) { $0.animation = nil }
            .offset(y: isEmpty ? lift : 0)
            // Outside the offset: inside it the frame would carry the lift and the placement would chase itself.
            .onGeometryChange(for: EmptyStageMetrics.self) { proxy in
                EmptyStageMetrics(top: proxy.frame(in: .named(EmptyStageSpace.name)).minY, height: proxy.size.height)
            } action: { metrics = $0 }
            .animation(plays ? MokunMotion.stageGlide : nil, value: isEmpty)
            // Behind the group, not over it: the composer's floating panels paint above the greeting and starters.
            .background(alignment: .top) {
                EmptyStageHeadline(mode: mode, incognito: incognito)
                    .id(epoch)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { headlineHeight = $0 }
                    .padding(.bottom, EmptyStagePlacement.headlineGap)
                    .modifier(EmptyStageLeave(isEmpty: isEmpty, plays: plays, rise: true))
                    .offset(y: lift)
                    .alignmentGuide(.top) { $0[.bottom] }
            }
            .background(alignment: .bottom) {
                EmptyStageStarters(mode: mode, incognito: incognito, isEmpty: isEmpty)
                    .padding(.top, 12)
                    .modifier(EmptyStageLeave(isEmpty: isEmpty, plays: plays, rise: false))
                    .offset(y: lift)
                    .alignmentGuide(.bottom) { $0[.top] }
            }
            .onChange(of: lift, initial: true) { _, next in
                if isEmpty { pinnedLift = next }
            }
            .onChange(of: isEmpty) { _, nowEmpty in
                if nowEmpty { epoch += 1 }
            }
    }
}

/// The greeting and the starters step out as the first turn begins: fade, and blur and rise a little unless Reduce
/// Motion is on. They stay mounted (hidden) so leaving needs no removal transition, whose animation could
/// not be told apart from a chat switch.
private struct EmptyStageLeave: ViewModifier {
    let isEmpty: Bool
    let plays: Bool
    /// The greeting rises as it leaves; the starters, below the composer, stay put.
    let rise: Bool

    func body(content: Content) -> some View {
        content
            .opacity(isEmpty ? 1 : 0)
            .offset(y: isEmpty || !rise || !MokunMotion.isEnabled ? 0 : -8)
            .blur(radius: isEmpty ? 0 : MokunMotion.stageLeaveBlur)
            .animation(plays ? MokunMotion.stageLeave : nil, value: isEmpty)
            .allowsHitTesting(isEmpty)
            // Hiding alone leaves the buttons inside in the accessibility tree.
            .accessibilityElement(children: isEmpty ? .contain : .ignore)
            .accessibilityHidden(!isEmpty)
    }
}

extension View {
    /// The transcript region while the conversation is empty and as its first turn arrives: hidden, then
    /// risen into place after the composer has started to move.
    func emptyStageReveal(isEmpty: Bool, plays: Bool) -> some View {
        opacity(isEmpty ? 0 : 1)
            .offset(y: isEmpty && MokunMotion.isEnabled ? 12 : 0)
            .animation(plays ? MokunMotion.stageReveal : nil, value: isEmpty)
    }
}

// MARK: - Headline

/// "Good evening, Alex." or one line of the day, or in an incognito chat what incognito means.
private struct EmptyStageHeadline: View {
    let mode: MokunSurfaceMode
    let incognito: Bool

    var body: some View {
        if incognito && mode == .chat {
            Text(IncognitoEmptyCopy.title)
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .accessibilityAddTraits(.isHeader)
        } else {
            StartGreeting(surface: mode).id(mode)
        }
    }
}

// MARK: - Starters

/// One row under the composer: the surface's starter pills, a project's newest files, or in an incognito
/// chat its three facts.
private struct EmptyStageStarters: View {
    let mode: MokunSurfaceMode
    let incognito: Bool
    let isEmpty: Bool

    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatProjectStore.self) private var chatProjects: ChatProjectStore?
    @State private var projectFiles: [ProjectArtifactEntry] = []

    private var project: ChatProject? {
        ComposerProjectContext.project(
            mode: mode,
            isDesignComposer: false,
            isIncognito: incognito,
            workspaceRoot: apiService.scope?.workspaceRoot,
            projects: chatProjects?.chatTabProjects ?? []
        )
    }

    var body: some View {
        Group {
            if incognito && mode == .chat {
                incognitoFacts
            } else {
                pills(EmptyStarters.resolve(surface: mode, projectFiles: projectFiles))
            }
        }
        .frame(maxWidth: .infinity)
        .task(id: isEmpty ? project?.id : nil) { await loadProjectFiles() }
    }

    private func pills(_ starters: [EmptyStarter]) -> some View {
        row(spacing: 8) { ForEach(starters) { EmptyStarterButton(starter: $0) } }
    }

    /// One centred row, or several where the column is too narrow for it.
    private func row(spacing: CGFloat, @ViewBuilder items: () -> some View) -> some View {
        let items = items()
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: spacing) { items }
            FlowLayout(spacing: spacing, fillsWidth: false) { items }
        }
        .frame(maxWidth: .infinity)
    }

    private var incognitoFacts: some View {
        row(spacing: 16) {
            ForEach(IncognitoEmptyCopy.facts, id: \.label) { fact in
                Text(fact.label)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .help(fact.detail)
                    .accessibilityHint(fact.detail)
            }
        }
    }

    private func loadProjectFiles() async {
        guard isEmpty, let project else {
            projectFiles = []
            return
        }
        let listing = try? await apiService.listProjectArtifacts(projectId: project.id, scope: .project)
        guard !Task.isCancelled else { return }
        projectFiles = listing?.entries ?? []
    }
}

private struct EmptyStarterButton: View {
    let starter: EmptyStarter

    @Environment(\.composerCommands) private var composer

    var body: some View {
        Button(action: run) {
            MokunChip(systemImage: glyph) {
                Text(label).lineLimit(1).truncationMode(.middle)
            }
        }
        .buttonStyle(.plain)
        .help(tooltip)
        .accessibilityLabel(accessibilityLabel)
    }

    private var label: String {
        switch starter {
        case .prefill(let label, _), .chooseFile(let label): return label
        case .projectFile(let entry): return entry.fileName
        }
    }

    private var glyph: String? {
        if case .projectFile(let entry) = starter { return entry.inspectorArtifact.kind.icon }
        return nil
    }

    /// What the pill does, never its label again.
    private var tooltip: String {
        switch starter {
        case .prefill(_, let text): return text
        case .chooseFile: return String(localized: "Choose a file to attach")
        case .projectFile(let entry): return entry.file.path
        }
    }

    private var accessibilityLabel: String {
        if case .projectFile = starter { return String(localized: "Attach \(label)") }
        return label
    }

    private func run() {
        switch starter {
        case .prefill(_, let text): composer?.prefill(text)
        case .chooseFile: composer?.pickFile()
        case .projectFile(let entry): composer?.attach([URL(fileURLWithPath: entry.file.absolutePath)])
        }
    }
}

// MARK: - The chat view's side

extension ChatView {
    /// The open conversation as the stage reads it: empty by the same rule the timeline uses, and whether its
    /// opening turn is under way (what tells a first send from a stored chat loading into the open one).
    var emptyStageSnapshot: EmptyStageSnapshot {
        guard let state = apiService.currentState else {
            return EmptyStageSnapshot(sessionId: nil, isEmpty: false, firstTurnInFlight: false)
        }
        let facts = apiService.transcriptFacts
        let edges = ChatLiveEdges(
            generating: state.generating,
            live: apiService.liveTurn,
            lastAssistantHasTurnPresentation: facts.lastAssistantHasTurnPresentation
        )
        return EmptyStageSnapshot(
            sessionId: apiService.displayedSessionId,
            isEmpty: !timeline.cachedHasRealContent && !edges.showingLiveGeneration,
            firstTurnInFlight: EmptyStageTransition.firstTurnInFlight(
                hasUserMessage: facts.hasUserMessage,
                messageCount: facts.messageCount,
                generating: state.generating,
                lastIsUserMessage: state.messages.last?.isUser == true
            )
        )
    }
}

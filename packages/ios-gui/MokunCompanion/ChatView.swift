import MokunGUIKit
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct ChatView: View {
    let session: SessionSummary
    /// Set while the chat exists only on the phone: `session` is its placeholder and the first send creates it.
    var draft: DraftChat?
    @EnvironmentObject var api: CompanionAPI
    @Environment(\.chatShell) var shell
    @EnvironmentObject var mcp: McpSelectionStore
    @Environment(\.dynamicTypeSize) var dynamicTypeSize
    @Environment(\.accessibilityReduceMotion) var reduceMotion
    @ScaledMetric(relativeTo: .body) var composerButtonSide: CGFloat = 36
    @ScaledMetric(relativeTo: .body) var composerPlusSide: CGFloat = CompanionSpace.s48
    @StateObject var voice = VoiceDictation()
    @State var dictation = DictationMerge(base: "")
    @State var composerText = ""
    /// The rotating placeholder of the empty composer, drawn again when a turn ends.
    @State var composerPlaceholder = ComposerPlaceholders.pick(surface: .chat)
    @State private var opened = false
    @State var photoItems: [PhotosPickerItem] = []
    @State var showPhotoPicker = false
    /// Inline composer notice for attachment/send failures (the view already
    /// hosts two alerts; a third would fight them for presentation).
    @State var composerNotice: String?
    @State var uploadingPhoto = false
    @State var showBrowser = false
    @State var showInfo = false
    @State var infoSlot: ChatInfoSlot = .overview
    @State var showCommands = false
    @State var showPlus = false
    /// What the "+" sheet asked for; it runs once the sheet has dismissed.
    @State var pendingPlusAction: ChatPlusAction?
    @State var renaming = false
    @State var renameText = ""
    /// The server chat a draft's first send created, kept so a rejected send retries into it.
    @State var materialized: SessionSummary?
    /// Files picked before the first send; they upload once the chat exists.
    @State var draftAttachments: [DraftAttachment] = []
    @State var showCamera = false
    @State var showFileImporter = false
    @State var uploadingDoc = false
    /// A draft's first send (create, upload, send) is running; a second tap would create a second chat.
    @State var sendingDraft = false
    /// An "Edit" tap while the composer holds a draft waits for the person's yes.
    @State var pendingEdit: PendingMessageEdit?
    @State var editingMessageId: String?
    @StateObject var fullText = FullMessageTextStore()
    @EnvironmentObject var speech: CompanionSpeech
    @StateObject var talk = TalkModeController()
    /// A `setApprovalMode` (or plan approval) round trip is in flight.
    @State var approvalModeBusy = false
    /// Full auto was picked and waits for the one-line confirmation (`FullAutoConsent`).
    @State var confirmingFullAuto = false
    @AppStorage(FullAutoConsent.storageKey) var fullAutoAcknowledged = false
    /// A rewind or a per-file undo waits for the person's yes.
    @State var pendingRewind: String?
    @State var pendingRevert: FileRevert?
    @AppStorage(CompanionPreferenceKey.chatTextSize) var chatProseSize: Double = ChatTextSize.standard

    /// Project the chat belongs to (for per-project MCP selection).
    var projectId: String { session.projectId ?? ChatProjectCatalog.genericId }
    var projectName: String { session.projectName ?? String(localized: "Chats") }
    var enabledMcpServers: [String] {
        Array(mcp.enabledServers(project: projectId)).sorted()
    }

    /// Prose reading size — user-adjustable in Settings (Mac default ~14pt
    /// Palatino; the phone reads a touch larger).
    var proseSize: CGFloat { CGFloat(chatProseSize) }

    /// Last-known messages for this chat, shown read-only when the Mac is
    /// unreachable so the transcript isn't blank offline.
    @State private var cachedMessages: [ChatMessage] = []
    /// The plan the phone last saw for this chat, read while the Mac is out of reach.
    @State private var cachedTodos: [CompanionTodo] = []
    @State var showPlan = false
    /// The finished plan the person sent a message past; the strip hides it while the todos still match.
    @State var dismissedPlan: String?
    /// The transcript row whose activity sheet is open.
    @State private var activityTarget: TranscriptActivityTarget?

    var messages: [ChatMessage] {
        let live = (api.state.messages ?? []).filter(\.isTranscriptRow)
        if !live.isEmpty, api.state.sessionId == session.id { return EmailDraftPlacement.placed(live) }
        return EmailDraftPlacement.placed(cachedMessages.filter(\.isTranscriptRow))
    }

    /// One read of `messages` per render, with what each row needs of its neighbours. The rows leave out
    /// the mid-turn prose the turn's rail paints.
    private var transcriptSnapshot: TranscriptSnapshot {
        let all = messages
        let liveSteps = runState?.generating == true ? runState?.liveTurnPresentation?.steps ?? [] : []
        return TranscriptSnapshot(
            messages: all, covered: RailNarration.coveredIds(in: all, liveSteps: liveSteps),
            approvalMode: runState?.approvalMode,
            answering: runState?.generating == true || !(runState?.streamingText ?? "").isEmpty)
    }

    /// Every message of this chat, tool results included, as the runtime sent them.
    private var allMessages: [ChatMessage] {
        api.state.sessionId == session.id ? (api.state.messages ?? cachedMessages) : cachedMessages
    }

    /// Run records of the sub-agents, which the transcript rows leave out; agent rows of the rail paint them.
    var runMessages: [ChatMessage] {
        allMessages.filter { $0.subAgentRun != nil }
    }

    /// The Mac's background commands while this chat is the focused one.
    var backgroundTasks: [CompanionBackgroundTask] {
        api.state.sessionId == session.id ? api.state.backgroundTasks ?? [] : []
    }

    /// Thin status strip when the Mac is unreachable (asleep, Tailscale off,
    /// companion stopped). The chat below stays readable — it's the last
    /// received state.
    @ViewBuilder
    private var connectionBanner: some View {
        switch api.status {
        case .connecting where api.isRetrying:
            OfflineLine(lastSyncedAt: api.lastSyncedAt, retrying: true)
        case .connecting:
            HStack(spacing: CompanionSpace.s8) {
                ProgressView().controlSize(.small)
                Text("Reconnecting to your \(HostKind.current.name)…")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                Spacer()
            }
            .padding(.horizontal, CompanionSpace.s14)
            .padding(.vertical, CompanionSpace.s8)
            .background(CompanionTheme.panelMuted)
        case .failed:
            HStack(spacing: CompanionSpace.s8) {
                Image(systemName: "wifi.exclamationmark")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.danger)
                Text("\(HostKind.current.name) unreachable — asleep, or Tailscale off?")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(2)
                Spacer()
                Button("Retry") {
                    Haptics.tap()
                    Task { await api.reconnectIfNeeded() }
                }
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
            }
            .padding(.horizontal, CompanionSpace.s14)
            .padding(.vertical, CompanionSpace.s8)
            .background(CompanionTheme.danger.opacity(0.10))
        default:
            EmptyView()
        }
    }

    /// Re-encode the picked photo as JPEG capped at 2048px on the long edge:
    /// keeps HEIC out of the pipeline, and the runtime's vision ingestion
    /// downscales further anyway — no point shipping 12MP over Tailscale.
    nonisolated static func jpegPayload(from data: Data, maxDimension: CGFloat = 2048) -> Data? {
        guard let image = UIImage(data: data) else { return nil }
        let longEdge = max(image.size.width, image.size.height)
        guard longEdge > maxDimension else { return image.jpegData(compressionQuality: 0.85) }
        let scale = maxDimension / longEdge
        let newSize = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        // The renderer's default scale is the screen's (3x); the cap is in pixels.
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let renderer = UIGraphicsImageRenderer(size: newSize, format: format)
        let resized = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: newSize))
        }
        return resized.jpegData(compressionQuality: 0.85)
    }

    /// This chat is running — from the stream when it is focused, else from
    /// `sessionActivity` (focus moved elsewhere; the run keeps going).
    var isGenerating: Bool { api.state.isGenerating(session.id) }

    /// Asks belong to the chat that raised them; never show another chat's ask here.
    var pendingPermission: PendingPermission? { runState?.pendingPermission }
    private var pendingUserInput: PendingUserInput? { runState?.pendingUserInput }

    var body: some View {
        VStack(spacing: CompanionSpace.s0) {
            connectionBanner
            transcript
                .safeAreaInset(edge: .bottom, spacing: CompanionSpace.s0) { composerStack }
        }
        .companionBackground()
        .navigationTitle(session.displayTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { headerToolbar }
        .incognitoChat(isActive: showsIncognito, action: incognitoPillAction)
        .modifier(ChatLinkHost(
            sessionId: session.id,
            fileBase: ChatFileLink.chatBase(isCode: api.surface.isCode, workspaceRoot: session.workspaceRoot),
            isPresented: $showBrowser))
        .sheet(isPresented: $showInfo) { infoSheet }
        .sheet(isPresented: $showPlan) { PlanSheet(todos: planTodos, isGenerating: isGenerating) }
        .sheet(isPresented: $showPlus, onDismiss: runPendingPlusAction) { plusSheet }
        .modifier(ChatAttachmentPickers(
            showPhotos: $showPhotoPicker, photoItems: $photoItems, showFiles: $showFileImporter,
            onFiles: handleFileImport))
        .alert("Rename chat", isPresented: $renaming) {
            TextField("Title", text: $renameText)
            Button("Save") { saveRename() }
            Button("Cancel", role: .cancel) {}
        }
        .sheet(isPresented: $showCamera) {
            CameraPicker { image in uploadImage(image) }
                .ignoresSafeArea()
        }
        .sheet(isPresented: $showCommands) {
            CommandPickerView { command in
                // Prefix the draft — the runtime resolves "/id args" itself.
                composerText = "/\(command.id) \(composerText)"
            }
            .environmentObject(api)
            .presentationDetents([.medium, .large])
        }
        .onDisappear {
            voice.stop()
            speech.stopReadAloud(inChat: session.id)
        }
        .onChange(of: speech.failure) { _, failure in
            if let failure { composerNotice = failure }
        }
        .speechPrompts(enabled: !talk.presentsStage)
        .talkMode(talk, sessionId: session.id)
        .onChange(of: talk.failure) { _, failure in
            if let failure { composerNotice = failure }
        }
        .confirmationDialog(
            "Replace your draft?", isPresented: Binding(get: { pendingEdit != nil }, set: { if !$0 { pendingEdit = nil } }),
            titleVisibility: .visible, presenting: pendingEdit
        ) { edit in
            Button("Replace draft", role: .destructive) { beginEdit(edit) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Editing a message replaces the text you have typed.")
        }
        .task(id: session.id) {
            let sessionId = session.id
            fullText.bind { [api] messageId in
                await api.fetchFullMessageText(sessionId: sessionId, messageId: messageId)
            } fetchTurn: { [api] turnId in
                await api.fetchTurnSteps(sessionId: sessionId, turnId: turnId)
            }
        }
        .onChange(of: isGenerating) { _, generating in
            if !generating { refreshComposerPlaceholder() }
        }
        .task {
            Haptics.warm()
            refreshComposerPlaceholder()
            guard !opened else { return }
            opened = true
            if let draft {
                if let carry = shell.takeCarry(draft.id) {
                    if composerText.isEmpty { composerText = carry.text }
                    if draftAttachments.isEmpty { draftAttachments = carry.attachments }
                }
                applyPendingShareIfNeeded()
                return
            }
            let cached = ChatCache.loadTranscript(for: session.id)
            cachedMessages = cached?.messages ?? []
            cachedTodos = cached?.todos ?? []
            await api.openSession(session.id)
            await api.refreshThinkingMode()
            await speech.refreshStatus(api: api)
            applyPendingShareIfNeeded()
        }
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            uploadPhotoItems(items)
        }
        .modifier(ChatAsksModifier(permission: pendingPermission, userInput: pendingUserInput))
        .modifier(ChatConfirmations(
            fullAuto: $confirmingFullAuto, rewindRunId: $pendingRewind, revert: $pendingRevert,
            onFullAuto: confirmFullAuto, onRewind: rewind, onRevert: revert))
    }

    // MARK: - Transcript

    /// Branded empty state for a fresh chat: the logo and one greeting line, as on the Mac.
    private var emptyState: some View {
        VStack(spacing: CompanionSpace.s14) {
            Image("mokun-logo")
                .resizable()
                .interpolation(.high)
                .scaledToFit()
                .frame(width: 64, height: 64)
                .accessibilityHidden(true)
            NewChatGreeting(isCode: api.surface.isCode)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, CompanionSpace.s64)
    }

    /// In-flight Cursor rail (thinking + tools) while the model works.
    private var liveRailSteps: [TurnStepSnapshot]? {
        guard let live = runState, live.generating == true, let turn = live.liveTurnPresentation,
              !turn.steps.isEmpty else { return nil }
        let steps = fullText.steps(turn.steps, turnId: turn.turnId)
        let prepared = overlayLiveStreamingReasoning(steps, streamingReasoning: live.streamingReasoning)
        return prepared.isEmpty ? nil : prepared
    }

    /// Trailing status line for the live rail (waiting / idle); a running tool is a rail step with its runtime title.
    private var liveStatus: ChatGenerationStatusKind? {
        guard let live = runState, live.generating == true else { return nil }
        switch live.generationPhase {
        case "awaiting_permission": return .awaitingPermission
        case "awaiting_input": return .awaitingInput
        case "compacting": return .compacting
        default:
            return (live.streamingText ?? "").isEmpty
                ? .whimsicalIdle
                : .composing(tokensPerSecond: nil)
        }
    }

    /// The plan to show: the live one while this chat is focused, else the copy the phone holds.
    var planTodos: [CompanionTodo] { runState.map { $0.todos ?? [] } ?? cachedTodos }

    /// Live run state, only while it belongs to this chat (the socket follows
    /// whichever session the Mac has open).
    var runState: CompanionState? {
        api.state.sessionId == session.id ? api.state : nil
    }

    /// The answer the running turn is writing: one activity line from the first moment (the steps open on
    /// the activity sheet), the model's latest prose under it, then the streamed prose.
    private func liveAnswer(rowId: String) -> some View {
        let steps = liveRailSteps ?? []
        let streaming = runState?.streamingText ?? ""
        return VStack(alignment: .leading, spacing: CompanionSpace.s10) {
            if runState?.generating == true {
                TurnLiveActivityLine(
                    steps: steps, liveStatus: liveStatus, plan: TurnLivePlanItem(todos: runState?.todos, generating: true),
                    open: { activityTarget = TranscriptActivityTarget(id: rowId) })
                // Earlier prose of the turn stays on the sheet; only the newest line of it reads here.
                if streaming.isEmpty, let narration = steps.last(where: { $0.kind == .answer }) {
                    TurnPlainAnswerText(step: narration, proseSize: proseSize)
                }
            }
            if !streaming.isEmpty {
                MessageRow(
                    message: ChatMessage(
                        id: "streaming", role: "assistant", text: streaming, reasoning: nil, createdAt: nil, order: nil),
                    proseSize: proseSize,
                    fullText: fullText
                )
            }
        }
    }

    /// The steps of one transcript row's turn on the activity sheet. Keyed by the row, so a sheet opened on
    /// the live answer stays open, and turns to the finished steps, when the answer lands.
    private func activitySheet(rowId: String) -> some View {
        let item = transcriptSnapshot.items.first { $0.id == rowId }
        let finished: ChatMessage? = if case .message(let message, _) = item { message } else { nil }
        let live = runState?.liveTurnPresentation
        return TurnActivitySheet(
            steps: finished.flatMap { finishedRailSteps(of: $0, fullText: fullText) } ?? liveRailSteps ?? [],
            groups: (finished == nil ? live?.groups : finished?.turnPresentation?.groups) ?? [],
            isLive: finished == nil && runState?.generating == true,
            liveStatus: finished == nil ? liveStatus : nil,
            proseSize: proseSize,
            pendingPlan: finished == nil ? (runState?.todos ?? []).filter { $0.status == "pending" } : []
        )
        .environment(\.requestRailBodies, fullText.bodiesRequest(for: finished?.turnPresentation ?? live))
        .environment(\.companionRunMessages, runMessages)
        .environment(\.chatTextScale, proseSize / CompanionType.body)
        .environment(\.proseFace, ProseFace.body(isCodeSurface: api.surface.isCode))
        .environmentObject(api)
    }

    private var transcript: some View {
        let snapshot = transcriptSnapshot
        let talkDividers = TalkSessionDivider.titles(for: snapshot.messages.map { .init(id: $0.id, startedAt: $0.talk?.startedAt, createdAt: $0.createdAt) })
        return ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: CompanionSpace.s10) {
                    if snapshot.messages.isEmpty, (runState?.streamingText ?? "").isEmpty, !isGenerating {
                        emptyState
                    }
                    ForEach(snapshot.items) { row in
                        switch row {
                        case .message(let message, let rowId):
                            if let title = talkDividers[message.id] { TalkConversationDivider(title: title) }
                            MessageRow(
                                message: message, proseSize: proseSize, planApprovalMessageId: snapshot.planCardId,
                                fullText: fullText, actions: messageActions(message),
                                onRevertFile: revertAction(for: message, in: snapshot),
                                onOpenActivity: { activityTarget = TranscriptActivityTarget(id: rowId) })
                                .transition(.opacity)
                                .contextMenu {
                                    if message.compaction == nil, message.emailDraft == nil { messageMenu(message) }
                                }
                        case .liveAnswer(let rowId):
                            liveAnswer(rowId: rowId)
                        }
                    }
                    if let permission = pendingPermission {
                        ApprovalCard(
                            ask: permission, onDecide: { await api.resolve($0, for: permission) },
                            onOutcome: showApprovalOutcome
                        )
                        .id(permission.toolCallId ?? "approval")
                        .transition(.opacity)
                    }
                    if let notice = runState?.terminalNotice {
                        GenerationNoticeCard(notice: notice, proseSize: proseSize)
                            .id("notice")
                            .transition(.opacity)
                    }
                    if let runState, runState.canContinue {
                        ContinueGenerationButton(proseSize: proseSize) {
                            if await !api.resumeGeneration() {
                                Haptics.warning()
                                composerNotice = String(localized: "Couldn't continue the run.")
                            }
                        }
                        .id("continue")
                        .transition(.opacity)
                    }
                    TranscriptTail()
                }
                .environment(\.companionRunMessages, runMessages)
                .environment(\.toolMessageIndex, ToolMessageIndex(allMessages))
                .environment(\.chatTextScale, proseSize / CompanionType.body)
                .environment(\.proseFace, ProseFace.body(isCodeSurface: api.surface.isCode))
                .padding(.horizontal, CompanionSpace.s20)
                .padding(.vertical, CompanionSpace.s16)
            }
            .scrollDismissesKeyboard(.interactively)
            .dismissesKeyboardOnTap()
            // A gradual fade under the header instead of the hard line the system picks for this layout.
            .scrollEdgeEffectStyle(.soft, for: .top)
            .transcriptFollow(resumeOn: snapshot.messages.last(where: { $0.role == "user" })?.id)
            .sheet(item: $activityTarget) { target in activitySheet(rowId: target.id) }
            .onChange(of: pendingPermission?.toolCallId) { _, id in
                guard let id else { return }
                Haptics.tap()
                withAnimation { proxy.scrollTo(id, anchor: .bottom) }
            }
        }
    }
}

/// The transcript row whose turn the activity sheet shows.
struct TranscriptActivityTarget: Identifiable, Equatable {
    let id: String
}

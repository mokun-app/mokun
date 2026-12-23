// Models/AgentStatePatchPlane.swift
// Applies a runtime `statePatch` to the local AgentState.
//
// The runtime broadcasts a lightweight patch (see `PATCHABLE_STATE_KEYS` in
// `ipc/state-broadcaster.ts`) instead of the full state whenever only live
// fields — or an incremental `messagesDelta` — changed. That keeps the 20 Hz
// streaming path off the whole transcript.
//
// A hand-listed rebuild would reset any field it forgot and ignore any field the
// runtime newly declared patchable. Instead copy-with carries every untouched field over without
// being named, and the patchable keys ARE the table's keys — so
// `AgentStatePatchPlane.patchableKeys` cannot drift from what is implemented.
// `AgentStatePatchContractTests` compares that set against the runtime's list.

import Foundation
import Synchronization

/// Patch values that did not decode since the last `take()`. A patch that
/// cannot be applied leaves the local state behind the runtime's, so the
/// service reads this after each patch and resyncs with a full state fetch.
enum PatchDecodeFailures {
    private static let count = Mutex(0)

    static func record() { count.withLock { $0 += 1 } }

    static func take() -> Int { count.withLock { value in
        defer { value = 0 }
        return value
    } }
}

/// Patch merge runs on the UI service (`MokunAPIService` is `@MainActor`). Isolating
/// the table here keeps the immutable applier map off the global nonisolated
/// concurrency check without `@unchecked Sendable` on `AgentState`.
@MainActor
enum AgentStatePatchPlane {
    /// Who is told when a patch changes a key. Readers subscribe to the group
    /// that owns the fields they show (`MokunAPIService` accessors), so a patch
    /// wakes only the views it can affect. A key without an explicit group is
    /// `.state`.
    enum Group: CaseIterable {
        /// Chrome and composer state.
        case state
        /// Transcript rows and the plan. `currentState` readers see it; the
        /// shell reads `MokunAPIService.transcriptFacts` instead.
        case transcript
        /// Per-token answer / thinking growth and telemetry (~20 Hz).
        case streaming
        /// The running turn: rail steps, tool records, active tool, sub-agents.
        case liveTurn
        /// Every live chat's status (the sidebar).
        case sessionActivity
        /// Disk revision, index progress, git strip and browser page.
        case workspace
    }

    /// One entry per wire key: the group it notifies and how it lands. Applies
    /// the value in place; a `nil`/NSNull value clears optional fields and is
    /// ignored for non-optional ones.
    private struct Applier {
        let group: Group
        let apply: (inout AgentState, Any) -> Void

        init(_ group: Group = .state, apply: @escaping (inout AgentState, Any) -> Void) {
            self.group = group
            self.apply = apply
        }
    }

    private static let appliers: [String: Applier] = [
        "generating": Applier { state, value in assign(&state.generating, value) },
        "generationPhase": Applier { state, value in assignOptional(&state.generationPhase, value) },
        "generationNotice": Applier { state, value in assignOptional(&state.generationNotice, value) },
        "generationFailureKind": Applier { state, value in assignOptional(&state.generationFailureKind, value) },
        "companionMood": Applier { state, value in assignOptional(&state.companionMood, value) },
        "talk": Applier { state, value in
            if value is NSNull { state.talk = nil; return }
            if let decoded: TalkState = decode(value) { state.talk = decoded }
        },
        "submitTopic": Applier { state, value in
            state.submitTopic = (value as? String).flatMap(SubmitTopic.init(rawValue:))
        },
        "canResumeGeneration": Applier { state, value in assignOptional(&state.canResumeGeneration, value) },
        "resumeUnavailableReason": Applier { state, value in
            assignOptional(&state.resumeUnavailableReason, value)
        },
        "streamingText": Applier(.streaming) { state, value in assignOptional(&state.streamingText, value) },
        "streamingTextAppend": Applier(.streaming) { state, value in
            guard let delta = value as? String, !delta.isEmpty else { return }
            append(delta, to: &state.streamingText)
        },
        "streamingReasoning": Applier(.streaming) { state, value in
            assignOptional(&state.streamingReasoning, value)
        },
        "streamingReasoningAppend": Applier(.streaming) { state, value in
            guard let delta = value as? String, !delta.isEmpty else { return }
            append(delta, to: &state.streamingReasoning)
        },
        "liveTurnPresentation": Applier(.liveTurn) { state, value in
            assignDecodable(&state.liveTurnPresentation, value)
        },
        "toolCallRecords": Applier(.liveTurn) { state, value in
            if value is NSNull { state.toolCallRecords = []; return }
            if let decoded: [ToolCallRecord] = decode(value) { state.toolCallRecords = decoded }
        },
        "harnessObservability": Applier { state, value in
            assignDecodable(&state.harnessObservability, value)
        },
        "harnessInlineNotice": Applier(.liveTurn) { state, value in
            assignOptional(&state.harnessInlineNotice, value)
        },
        "promptProgress": Applier(.streaming) { state, value in assignOptionalNumber(&state.promptProgress, value) },
        "tokensPerSecond": Applier(.streaming) { state, value in assignOptionalNumber(&state.tokensPerSecond, value) },
        "cacheHitRatio": Applier(.streaming) { state, value in assignOptionalNumber(&state.cacheHitRatio, value) },
        "completionTokens": Applier(.streaming) { state, value in assign(&state.completionTokens, value) },
        "taskBudget": Applier { state, value in assignDecodable(&state.taskBudget, value) },
        "usageLedger": Applier { state, value in assignDecodable(&state.usageLedger, value) },
        "isLoading": Applier { state, value in assign(&state.isLoading, value) },
        "contextTokens": Applier { state, value in assign(&state.contextTokens, value) },
        "contextUsageLevel": Applier { state, value in assignOptional(&state.contextUsageLevel, value) },
        "contextBreakdown": Applier { state, value in assignDecodable(&state.contextBreakdown, value) },
        "activeTool": Applier(.liveTurn) { state, value in assignOptional(&state.activeTool, value) },
        "activeToolCallId": Applier(.liveTurn) { state, value in assignOptional(&state.activeToolCallId, value) },
        "transcriptOlderAvailable": Applier(.transcript) { state, value in
            guard let next = value as? Bool else { return }
            state.transcriptOlderAvailable = AgentStateMerge.transcriptOlderAvailableApplyingPatch(
                previousFlag: state.transcriptOlderAvailable,
                incomingFlag: next,
                localMessageCount: state.messages.count
            )
        },
        "workspaceFilesRevision": Applier(.workspace) { state, value in
            assign(&state.workspaceFilesRevision, value)
        },
        "folderIndexProgress": Applier(.workspace) { state, value in
            assignDecodable(&state.folderIndexProgress, value)
        },
        "designSystemImportProgress": Applier(.workspace) { state, value in
            assignDecodable(&state.designSystemImportProgress, value)
        },
        "sessionActivity": Applier(.sessionActivity) { state, value in
            if value is NSNull { state.sessionActivity = [:]; return }
            if let decoded: [String: SessionActivity] = decode(value) { state.sessionActivity = decoded }
        },
        "unseenCompletions": Applier(.sessionActivity) { state, value in
            if value is NSNull { state.unseenCompletions = []; return }
            if let decoded: [String] = decode(value) { state.unseenCompletions = decoded }
        },
        "gitStrip": Applier(.workspace) { state, value in assignDecodable(&state.gitStrip, value) },
        "browserPane": Applier(.workspace) { state, value in assignDecodable(&state.browserPane, value) },
        "conversationOutline": Applier { state, value in assignDecodable(&state.conversationOutline, value) },
        "agentsStatus": Applier { state, value in assignDecodable(&state.agentsStatus, value) },
        "providerCatalogStatus": Applier { state, value in
            if value is NSNull { state.providerCatalogStatus = []; return }
            if let decoded: [ProviderCatalogStatusRow] = decode(value) { state.providerCatalogStatus = decoded }
        },
        "connectedProviders": Applier { state, value in
            if value is NSNull { state.connectedProviders = nil; return }
            if let decoded: [ConnectedProviderRow] = decode(value) { state.connectedProviders = decoded }
        },
        "localEngine": Applier { state, value in assignDecodable(&state.localEngine, value) },
        "mcpConnected": Applier { state, value in assign(&state.mcpConnected, value) },
        "mcpTotal": Applier { state, value in assign(&state.mcpTotal, value) },
        "activeTodoObligationEpochId": Applier { state, value in
            assignOptional(&state.activeTodoObligationEpochId, value)
        },
        "toolDiagnostics": Applier { state, value in assignDecodable(&state.toolDiagnostics, value) },
        "attachments": Applier { state, value in
            if value is NSNull { state.attachments = []; return }
            if let decoded: [StoreAttachment] = decode(value) { state.attachments = decoded }
        },
        "maxContextTokens": Applier { state, value in assign(&state.maxContextTokens, value) },
        "contextWindowSource": Applier { state, value in assignOptional(&state.contextWindowSource, value) },
        "workspaceSummary": Applier { state, value in assign(&state.workspaceSummary, value) },
        "chatThinkingEffective": Applier { state, value in assignOptional(&state.chatThinkingEffective, value) },
        "activeSubAgents": Applier(.liveTurn) { state, value in
            if value is NSNull { state.activeSubAgents = []; return }
            if let decoded: [SubAgentInfo] = decode(value) { state.activeSubAgents = decoded }
        },
        "composerQueue": Applier { state, value in
            state.composerQueue = ComposerQueueItem.decodeQueue(fromPatchValue: value)
        },
        "todos": Applier(.transcript) { state, value in
            if value is NSNull { state.todos = []; return }
            if let decoded: [TodoItem] = decode(value) { state.todos = decoded }
        },
        "pendingPermission": Applier { state, value in assignDecodable(&state.pendingPermission, value) },
        "messagesDelta": Applier(.transcript) { state, value in applyMessagesDelta(&state.messages, value) },
        "liveTurnDelta": Applier(.liveTurn) { state, value in applyLiveTurnDelta(&state.liveTurnPresentation, value) }
    ]

    /// The patch keys a group owns.
    static func keys(in group: Group) -> Set<String> {
        Set(appliers.filter { $0.value.group == group }.keys)
    }

    /// The groups a patch changes, in `Group.allCases` order. Keys this build
    /// does not apply change nothing and notify nobody.
    static func groups(touchedBy patch: [String: Any]) -> [Group] {
        let touched = Set(patch.keys.compactMap { appliers[$0]?.group })
        return Group.allCases.filter(touched.contains)
    }

    static func isStreamingOnly(_ patch: [String: Any]) -> Bool {
        groups(touchedBy: patch) == [.streaming]
    }

    /// What replacing the state wholesale changes: `.state` and `.transcript`
    /// always (their readers see the whole value), a narrow group only where
    /// its projection differs, every group for another chat or a first state.
    static func changedGroups(from old: AgentState?, to new: AgentState?) -> [Group] {
        guard let old, let new, old.sessionId == new.sessionId else { return Group.allCases }
        var changed: [Group] = [.state, .transcript]
        if LiveTurnProjection(old) != LiveTurnProjection(new) { changed.append(.liveTurn) }
        if old.sessionActivity != new.sessionActivity || old.unseenCompletions != new.unseenCompletions {
            changed.append(.sessionActivity)
        }
        if WorkspaceProjection(old) != WorkspaceProjection(new) { changed.append(.workspace) }
        return changed
    }

    /// Wire keys this client can apply. True by construction — it is the table.
    static var patchableKeys: Set<String> { Set(appliers.keys) }

    /// Keys present in the patch that this build does not understand. Non-empty
    /// means the runtime is newer than the app; the contract test exists so that
    /// shows up in CI rather than as a field that quietly stops updating.
    static func unknownKeys(in patch: [String: Any]) -> Set<String> {
        Set(patch.keys).subtracting(patchableKeys)
    }

    /// Copy-with: every field not named by the patch is carried over untouched.
    static func apply(_ patch: [String: Any], to state: AgentState) -> AgentState {
        var next = state
        apply(patch, to: &next)
        return next
    }

    /// In-place variant for hot patch streams. This avoids making another
    /// copy-with snapshot before appending each reasoning/text delta.
    static func apply(_ patch: [String: Any], to state: inout AgentState) {
        for key in leadingKeys {
            if let value = patch[key] { appliers[key]?.apply(&state, value) }
        }
        for (key, value) in patch where !leadingKeySet.contains(key) {
            appliers[key]?.apply(&state, value)
        }
    }

    /// Dictionary order is random per process, so keys another key reads or
    /// builds on go first: `messagesDelta` changes the transcript length that
    /// `transcriptOlderAvailable` is judged against, and a replace key
    /// (`streamingText`, `liveTurnPresentation`) must land before its
    /// append/delta twin. The remaining keys are independent of each other.
    private static let leadingKeys = [
        "messagesDelta", "streamingText", "streamingReasoning", "liveTurnPresentation"
    ]
    private static let leadingKeySet = Set(leadingKeys)

    // MARK: - Value coercion

    private static func assign<T>(_ target: inout T, _ value: Any) {
        if let typed = value as? T { target = typed }
    }

    private static func assignOptional<T>(_ target: inout T?, _ value: Any) {
        if value is NSNull { target = nil; return }
        if let typed = value as? T { target = typed }
    }

    private static func append(_ delta: String, to target: inout String?) {
        if target == nil {
            target = delta
        } else {
            target?.append(contentsOf: delta)
        }
    }

    /// JSON numbers arrive as `Int` or `Double` depending on whether the runtime
    /// happened to emit a fraction — accept both for `Double?` fields.
    private static func assignOptionalNumber(_ target: inout Double?, _ value: Any) {
        if value is NSNull { target = nil; return }
        if let double = value as? Double { target = double; return }
        if let int = value as? Int { target = Double(int) }
    }

    private static func assignDecodable<T: Decodable>(_ target: inout T?, _ value: Any) {
        if value is NSNull { target = nil; return }
        if let decoded: T = decode(value) { target = decoded }
    }

    private static func decode<T: Decodable>(_ value: Any) -> T? {
        if let typed = value as? T { return typed }
        if let decoded = try? IpcJSON.decode(value) as T { return decoded }
        PatchDecodeFailures.record()
        return nil
    }

    /// A transcript batch where one bad row must not drop the others.
    private nonisolated static func decodeRows(_ value: Any) -> [StoreMessage]? {
        guard let list = try? IpcJSON.decode(value) as LossyArray<StoreMessage> else { return nil }
        if list.skipped > 0 { PatchDecodeFailures.record() }
        return list.elements
    }

    // MARK: - Off-main preparation

    /// Replace the JSON of the heavy keys with typed values before the patch
    /// hops to the main actor. Each of these is a JSONSerialization round trip
    /// plus a Codable pass (transcript upserts, rail steps, records); appliers
    /// take either shape, so this only moves work off the main thread.
    nonisolated static func predecoded(_ patch: [String: Any]) -> [String: Any] {
        var prepared = patch
        if var delta = patch["messagesDelta"] as? [String: Any], let upsert = delta["upsert"],
           !(upsert is [StoreMessage]), let messages = decodeRows(upsert) {
            delta["upsert"] = messages
            prepared["messagesDelta"] = delta
        }
        if var delta = patch["liveTurnDelta"] as? [String: Any] {
            if let upsert = delta["upsertSteps"], let steps = try? IpcJSON.decode(upsert) as [TurnStepSnapshot] {
                delta["upsertSteps"] = steps
            }
            if let files = delta["filesChanged"], !(files is NSNull),
               let summary = try? IpcJSON.decode(files) as TurnFilesChangedSummary {
                delta["filesChanged"] = summary
            }
            prepared["liveTurnDelta"] = delta
        }
        predecode(&prepared, "liveTurnPresentation", as: LiveTurnPresentation.self)
        predecode(&prepared, "toolCallRecords", as: [ToolCallRecord].self)
        predecode(&prepared, "activeSubAgents", as: [SubAgentInfo].self)
        predecode(&prepared, "taskBudget", as: TaskBudget.self)
        predecode(&prepared, "contextBreakdown", as: ContextBreakdown.self)
        predecode(&prepared, "usageLedger", as: UsageLedgerView.self)
        predecode(&prepared, "harnessObservability", as: HarnessObservability.self)
        predecode(&prepared, "sessionActivity", as: [String: SessionActivity].self)
        predecode(&prepared, "composerQueue", as: [ComposerQueueItem].self)
        predecode(&prepared, "todos", as: [TodoItem].self)
        predecode(&prepared, "pendingPermission", as: PendingPermission.self)
        return prepared
    }

    private nonisolated static func predecode<T: Decodable>(
        _ patch: inout [String: Any],
        _ key: String,
        as type: T.Type
    ) {
        guard let raw = patch[key], !(raw is NSNull), let typed = try? IpcJSON.decode(raw) as T else { return }
        patch[key] = typed
    }

    /// Merge incremental transcript upserts/removes (see runtime `messages-delta.ts`).
    private static func applyMessagesDelta(_ messages: inout [StoreMessage], _ value: Any) {
        guard let object = value as? [String: Any] else { return }
        var upsert: [StoreMessage]?
        if let raw = object["upsert"] { upsert = (raw as? [StoreMessage]) ?? decodeRows(raw) }

        // The pre-delta transcript only retires optimistic user placeholders;
        // holding it makes the first mutation copy every row.
        let arrivesUser = upsert?.contains { row in
            row.role == .user && !messages.contains { $0.id == row.id }
        } == true
        let before = arrivesUser ? messages : []

        if let removeAny = object["removeIds"] as? [Any] {
            let removeIds = Set(removeAny.compactMap { $0 as? String })
            if !removeIds.isEmpty {
                messages.removeAll { removeIds.contains($0.id) }
            }
        }

        guard let upsert else { return }
        for message in upsert {
            if let index = messages.firstIndex(where: { $0.id == message.id }) {
                messages[index] = message
                continue
            }
            if let insertAt = messages.firstIndex(where: { $0.order > message.order }) {
                messages.insert(message, at: insertAt)
            } else {
                messages.append(message)
            }
        }
        guard arrivesUser else { return }
        messages = AgentStateMerge.reconcilingOptimisticUserPlaceholders(
            merged: messages,
            before: before,
            authoritative: upsert
        )
    }

    /// Merge incremental live-rail steps (see runtime `live-turn-delta.ts`).
    private static func applyLiveTurnDelta(
        _ presentation: inout LiveTurnPresentation?,
        _ value: Any
    ) {
        if value is NSNull { presentation = nil; return }
        guard let object = value as? [String: Any],
              let turnId = object["turnId"] as? String,
              !turnId.isEmpty else { return }

        var steps = (presentation?.turnId == turnId ? presentation?.steps : nil) ?? []
        if let removeAny = object["removeStepIds"] as? [Any] {
            let removeIds = Set(removeAny.compactMap { $0 as? String })
            if !removeIds.isEmpty {
                steps.removeAll { removeIds.contains($0.id) }
            }
        }
        if let upsertRaw = object["upsertSteps"],
           let upsert: [TurnStepSnapshot] = decode(upsertRaw) {
            for step in upsert {
                if let index = steps.firstIndex(where: { $0.id == step.id }) {
                    steps[index] = step
                } else {
                    steps.append(step)
                }
            }
        }

        let startedAt: TimeInterval = {
            if let number = object["startedAt"] as? Double { return number }
            if let number = object["startedAt"] as? Int { return Double(number) }
            return presentation?.startedAt ?? Date().timeIntervalSince1970 * 1000
        }()

        var next = LiveTurnPresentation(
            turnId: turnId,
            steps: steps,
            startedAt: startedAt,
            collapseSummary: presentation?.collapseSummary,
            groups: presentation?.turnId == turnId ? presentation?.groups : nil,
            filesChanged: presentation?.filesChanged,
            bodiesDeferred: presentation?.bodiesDeferred
        )
        if object.keys.contains("collapseSummary") {
            if object["collapseSummary"] is NSNull {
                next.collapseSummary = nil
            } else if let summary = object["collapseSummary"] as? String {
                next.collapseSummary = summary
            }
        }
        if object.keys.contains("groups") {
            next.groups = object["groups"] is NSNull ? nil : decode(object["groups"] as Any)
        }
        if object.keys.contains("filesChanged") {
            if object["filesChanged"] is NSNull {
                next.filesChanged = nil
            } else if let decoded: TurnFilesChangedSummary = decode(object["filesChanged"] as Any) {
                next.filesChanged = decoded
            }
        }
        presentation = next
    }
}

// Chat/GenerationStatusPresentation.swift
// Pure presentation helpers for in-progress assistant output.

import MokunGUIKit
import Foundation

let generationIdlePhraseCycleDuration: TimeInterval = 5

let chatModePhrases = [
    String(localized: "Gathering thoughts…"),
    String(localized: "Thinking this through…"),
    String(localized: "Considering possibilities…"),
    String(localized: "Mulling it over…"),
    String(localized: "Putting words together…"),
    String(localized: "Finding the right angle…"),
    String(localized: "Connecting the dots…"),
    String(localized: "Composing a thoughtful reply…"),
    String(localized: "Weighing perspectives…"),
    String(localized: "Letting ideas simmer…"),
    String(localized: "Exploring that question…"),
    String(localized: "Turning this over in my mind…"),
    String(localized: "Looking at this from all sides…"),
    String(localized: "Crafting a good answer…"),
    String(localized: "Piecing things together…"),
    String(localized: "Brewing something nice…"),
    String(localized: "Stirring the thought soup…"),
    String(localized: "Untangling ideas…"),
    String(localized: "Rummaging through knowledge…"),
    String(localized: "Polishing the response…"),
    String(localized: "Warming up the idea oven…"),
    String(localized: "Shaking the magic 8-ball…"),
    String(localized: "Consulting the wisdom crystals…"),
    String(localized: "Lighting the thinking candle…"),
    String(localized: "Dusting off the good answers…"),
    String(localized: "Opening a fresh page…"),
    String(localized: "Sharpening the pencil…"),
    String(localized: "Flipping through mental notes…"),
    String(localized: "Tuning the creative frequency…"),
    String(localized: "Idea garden is blooming…"),
    String(localized: "Hold on, this is a good one…"),
    String(localized: "Getting excited about this…"),
    String(localized: "Oh, I have thoughts on this…"),
    String(localized: "This is an interesting one…"),
    String(localized: "Let me think about this properly…"),
    String(localized: "Organizing my enthusiasm…"),
    String(localized: "Taking a deep breath first…"),
    String(localized: "Settling into focus mode…"),
    String(localized: "Patience is a virtue they say…"),
    String(localized: "Letting the useful answer surface…"),
    String(localized: "Finding the crisp version…"),
    String(localized: "Giving this a gentle shake…"),
    String(localized: "Holding the thought up to the light…"),
    String(localized: "Arranging the pieces quietly…"),
    String(localized: "Looking for the satisfying shape…"),
    String(localized: "Making room for nuance…"),
    String(localized: "Choosing the helpful path…"),
]

let codeModePhrases = [
    String(localized: "Initializing context matrix…"),
    String(localized: "Calibrating syntax sensors…"),
    String(localized: "Loading neural toolchain…"),
    String(localized: "Synchronizing runtime modules…"),
    String(localized: "Compiling good vibes…"),
    String(localized: "Parsing stack trace emotionally…"),
    String(localized: "Building temporary reality…"),
    String(localized: "Gently waking up source code…"),
    String(localized: "Injecting caffeine into runtime…"),
    String(localized: "Taming dependency graph…"),
    String(localized: "Negotiating order from chaos…"),
    String(localized: "Sorting tokens with care…"),
    String(localized: "AST whispering optimizations…"),
    String(localized: "CPU doing a warm-up stretch…"),
    String(localized: "Memory preparing itself…"),
    String(localized: "Interviewing exceptions…"),
    String(localized: "Build system is meditating…"),
    String(localized: "API responding slowly but honestly…"),
    String(localized: "Modules greeting each other politely…"),
    String(localized: "Runtime putting on work clothes…"),
    String(localized: "Garbage collector tidying quietly…"),
    String(localized: "Bits debating architecture…"),
    String(localized: "Cache remembering vaguely…"),
    String(localized: "Optimizer waking up reluctantly…"),
    String(localized: "Code undergoing socialization…"),
    String(localized: "Functions learning teamwork…"),
    String(localized: "Mapping dependency jungle…"),
    String(localized: "Imports finding a home…"),
    String(localized: "Build plan under moral review…"),
    String(localized: "Tests searching for purpose…"),
    String(localized: "CI pipeline starting cautiously…"),
    String(localized: "Deployment putting on a helmet…"),
    String(localized: "Production looking suspicious…"),
    String(localized: "Logs writing their diary…"),
    String(localized: "Refactoring reality…"),
    String(localized: "git blame-ing the universe…"),
    String(localized: "Resolving merge conflicts with destiny…"),
    String(localized: "npm install patience…"),
    String(localized: "Rebasing on good intentions…"),
    String(localized: "Linting your thoughts…"),
    String(localized: "Containerizing the answer…"),
    String(localized: "Spawning worker threads…"),
    String(localized: "Awaiting the promise of clarity…"),
    String(localized: "Hydrating the response cache…"),
    String(localized: "Recursing through possibilities…"),
    String(localized: "Unwrapping optionals carefully…"),
    String(localized: "Debouncing first impressions…"),
    String(localized: "Hot-reloading brain cells…"),
    String(localized: "Patching coherence…"),
    String(localized: "Checking the sharp edges…"),
    String(localized: "Smoothing the rough branch…"),
    String(localized: "Letting the compiler breathe…"),
    String(localized: "Inspecting the tiny hinge…"),
    String(localized: "Making the local model look fancy…"),
    String(localized: "Loading curiosity…"),
    String(localized: "Interrogating the stack trace…"),
]

/// Themed working-line pools. The runtime's `submitTopic` picks one of
/// debug / data / plan / explain; the rest have no language-free signal and
/// ride their surface's general pool (`chatGeneralPhrases` / `codeGeneralPhrases`), so no phrase is lost.
private let creativePhrases: [String] = [
    String(localized: "Summoning the muse…"),
    String(localized: "Dipping pen in inspiration…"),
    String(localized: "Words are finding their rhythm…"),
    String(localized: "Letting creativity flow…"),
    String(localized: "Weaving sentences together…"),
    String(localized: "Drafting with care…")
]

private let explainPhrases: [String] = [
    String(localized: "Finding the clearest way to explain…"),
    String(localized: "Building an intuition bridge…"),
    String(localized: "Simplifying without losing the magic…"),
    String(localized: "Making the complex feel friendly…"),
    String(localized: "Choosing the right analogy…"),
    String(localized: "Translating from expert to human…")
]

private let debugPhrases: [String] = [
    String(localized: "Putting on detective hat…"),
    String(localized: "Following the trail of breadcrumbs…"),
    String(localized: "Narrowing down suspects…"),
    String(localized: "Reproducing the crime scene…"),
    String(localized: "Isolating the troublemaker…")
]

private let designPhrases: [String] = [
    String(localized: "Sketching in pixels…"),
    String(localized: "Aligning things beautifully…"),
    String(localized: "Picking the perfect shade…"),
    String(localized: "Making it feel just right…"),
    String(localized: "Balancing form and function…"),
    String(localized: "Pixel-perfecting the details…"),
    String(localized: "Quieting the visual noise…"),
    String(localized: "Finding the calmer rhythm…"),
    String(localized: "Giving the interface a small exhale…")
]

private let dataPhrases: [String] = [
    String(localized: "Crunching the numbers…"),
    String(localized: "Finding patterns in the noise…"),
    String(localized: "Letting the data tell its story…"),
    String(localized: "Tabulating insights…"),
    String(localized: "Running the mental spreadsheet…"),
    String(localized: "Correlating the evidence…")
]

private let planPhrases: [String] = [
    String(localized: "Sketching the blueprint…"),
    String(localized: "Thinking architecturally…"),
    String(localized: "Mapping the territory…"),
    String(localized: "Considering trade-offs…"),
    String(localized: "Drawing the big picture first…"),
    String(localized: "Laying foundations carefully…")
]

private let communicationPhrases: [String] = [
    String(localized: "Finding the right tone…"),
    String(localized: "Drafting diplomatically…"),
    String(localized: "Balancing warmth and clarity…"),
    String(localized: "Choosing words with care…"),
    String(localized: "Striking the right chord…"),
    String(localized: "Composing thoughtfully…")
]

private let mathPhrases: [String] = [
    String(localized: "Carrying the one…"),
    String(localized: "Working through the logic…"),
    String(localized: "Solving step by step…"),
    String(localized: "Running mental calculations…"),
    String(localized: "Checking the math twice…"),
    String(localized: "Following the proof trail…")
]

private let recipePhrases: [String] = [
    String(localized: "Preheating the idea oven…"),
    String(localized: "Measuring ingredients carefully…"),
    String(localized: "Letting the flavors mingle…"),
    String(localized: "Tasting as we go…"),
    String(localized: "Following the recipe of intuition…"),
    String(localized: "Seasoning to perfection…")
]

private let travelPhrases: [String] = [
    String(localized: "Unfolding the map…"),
    String(localized: "Charting the course…"),
    String(localized: "Exploring possibilities…"),
    String(localized: "Packing ideas for the journey…"),
    String(localized: "Checking all the routes…"),
    String(localized: "Finding the scenic path…")
]

private let healthPhrases: [String] = [
    String(localized: "Taking a mindful breath…"),
    String(localized: "Centering the response…"),
    String(localized: "Stretching toward an answer…"),
    String(localized: "Finding balance…"),
    String(localized: "Listening to the body of evidence…"),
    String(localized: "Flowing through ideas…")
]

private let musicPhrases: [String] = [
    String(localized: "Finding the right tempo…"),
    String(localized: "Harmonizing ideas…"),
    String(localized: "Tuning into the right frequency…"),
    String(localized: "Composing the answer…"),
    String(localized: "Building to the chorus…"),
    String(localized: "Mixing the tracks of thought…")
]

private let performancePhrases: [String] = [
    String(localized: "Profiling the thought process…"),
    String(localized: "Optimizing for clarity…"),
    String(localized: "Reducing cognitive overhead…"),
    String(localized: "Finding the hot path…"),
    String(localized: "Trimming unnecessary cycles…"),
    String(localized: "Caching the insight…")
]

private let testPhrases: [String] = [
    String(localized: "Asserting correctness…"),
    String(localized: "Running mental test suite…"),
    String(localized: "Checking edge cases…"),
    String(localized: "Verifying assumptions…"),
    String(localized: "Green-lighting the logic…"),
    String(localized: "Coverage: thinking…")
]

private let aiPhrases: [String] = [
    String(localized: "Thinking about thinking…"),
    String(localized: "Meta-cognition engaged…"),
    String(localized: "Layers of abstraction activating…"),
    String(localized: "Tokens aligning meaningfully…"),
    String(localized: "Attention mechanisms focusing…"),
    String(localized: "Inference in progress…")
]

private func topicPhrases(_ topic: SubmitTopic) -> [String] {
    switch topic {
    case .bug: return debugPhrases
    case .data: return dataPhrases
    case .plan: return planPhrases
    case .explain: return explainPhrases
    case .research: return []
    }
}

let chatGeneralPhrases: [String] = chatModePhrases + creativePhrases + communicationPhrases
    + mathPhrases + recipePhrases + travelPhrases + healthPhrases + musicPhrases

let codeGeneralPhrases: [String] = codeModePhrases + designPhrases + performancePhrases
    + testPhrases + aiPhrases

private func stablePhraseSeed(_ text: String) -> Int {
    text.unicodeScalars.reduce(17) { partial, scalar in
        (partial &* 31 &+ Int(scalar.value)) & 0x7fffffff
    }
}

private func shuffledPhraseIndex(
    at date: Date,
    count: Int,
    seed: Int
) -> Int {
    guard count > 0 else { return 0 }
    let bucket = Int(date.timeIntervalSinceReferenceDate / generationIdlePhraseCycleDuration)
    let mixed = (bucket &* 1_103_515_245) &+ (seed &* 12_345)
    return (mixed & 0x7fffffff) % count
}

func generationIdlePhrase(
    at date: Date,
    mode: MokunSurfaceMode = .code,
    submitTopic: SubmitTopic? = nil
) -> String {
    if let submitTopic {
        let themed = topicPhrases(submitTopic)
        if !themed.isEmpty {
            let idx = shuffledPhraseIndex(
                at: date,
                count: themed.count,
                seed: stablePhraseSeed(submitTopic.rawValue)
            )
            return themed[idx]
        }
    }

    let phrases = mode == .chat ? chatGeneralPhrases : codeGeneralPhrases
    let idx = shuffledPhraseIndex(
        at: date,
        count: phrases.count,
        seed: mode == .chat ? 7_331 : 19_991
    )
    return phrases[idx]
}

func generationActiveToolLabel(_ tool: String, mode: MokunSurfaceMode) -> String {
    // What the agent is doing *right now* when only the tool name is known (no runtime
    // step yet). A few labels are mode-aware ("Reading…" in chat vs "Reading the code…" in code).
    let name = tool.lowercased()

    // Browser automation reads the same in both modes and wins over the generic
    // mcp/tool fallback — a playwright tool is still browser work.
    if name.contains("browser") || name.contains("playwright") {
        return String(localized: "Driving browser…")
    }
    if name == "workspace_read" || name == "read_artifact" {
        return mode == .code ? String(localized: "Reading the code…") : String(localized: "Reading…")
    }
    if name == "workspace_search" || name == "workspace_glob" || name == "workspace_ls" {
        return String(localized: "Looking through files…")
    }
    if name == "workspace_write" || name == "workspace_create" {
        return mode == .code ? String(localized: "Writing code…") : String(localized: "Writing…")
    }
    if name.contains("edit") || name.contains("replace") || name.contains("append") {
        return mode == .code ? String(localized: "Editing code…") : String(localized: "Editing…")
    }
    if name == "workspace_verify_project" || name.hasSuffix("_verify_project") {
        return String(localized: "Verifying project…")
    }
    if name.hasPrefix("validate") || name.hasSuffix("_check") || name.hasSuffix("_scan") {
        return name.contains("artifact") ? String(localized: "Checking file…") : String(localized: "Checking…")
    }
    if name.contains("artifact") || name == "create_document" || name == "create_presentation" {
        return String(localized: "Building file…")
    }
    if name.hasPrefix("git_") {
        switch name {
        case "git_push": return String(localized: "Pushing branch…")
        case "git_commit": return String(localized: "Committing…")
        default: return String(localized: "Working with git…")
        }
    }
    if name == "web_search" { return String(localized: "Searching the web…") }
    if name == "deep_research" { return String(localized: "Researching…") }
    if name == "web_fetch" || name == "web_collect" || name == "download_file" { return String(localized: "Fetching…") }

    // Unknown / mcp tools — mode-aware generic phrasing.
    return mode == .chat ? chatToolLabelFallback(name) : codeToolLabelFallback(name)
}

private func chatToolLabelFallback(_ tool: String) -> String {
    if tool.contains("browser") || tool.contains("playwright") { return String(localized: "Using browser…") }
    if tool.hasPrefix("mcp") { return String(localized: "Using a tool…") }
    return String(localized: "Working on it…")
}

private func codeToolLabelFallback(_ tool: String) -> String {
    if tool.contains("browser") || tool.contains("playwright") { return String(localized: "Using browser…") }
    if tool.hasPrefix("mcp") { return String(localized: "Using a tool…") }
    return String(localized: "Working…")
}

// MARK: - Shared generation status

enum GenerationPhaseKind: String {
    case idle
    case working
    case compacting
    case waitingProvider = "waiting_provider"
    case loadingModel = "loading_model"
    case waitingForModel = "waiting_for_model"
    case awaitingPermission = "awaiting_permission"
    case awaitingInput = "awaiting_input"
    case failed
    case stopped
}

enum ChatGenerationStatusKind: Equatable {
    case hidden
    case prefill(percent: Int, fraction: Double)
    case waitingProvider
    /// Mokun's own engine reads the chat's model into memory; `text` is what it says about a load that takes long.
    case loadingModel(text: String? = nil)
    /// Another chat still uses the model that is loaded.
    case waitingForModel
    case awaitingPermission
    case awaitingInput
    case whimsicalIdle
    case activeTool(name: String, label: String)
    /// Context bridge / history compaction in flight (can take tens of seconds).
    case compacting
    case composing(tokensPerSecond: Double?)
    /// `errorKind` is the runtime `generationFailureKind`; the message is display text in the UI language.
    case failed(message: String?, errorKind: String? = nil)
    case stopped(message: String?)
}

extension ChatGenerationStatusKind {
    /// What the run waits for before the model answers; `nil` when it does not.
    var modelWaitText: String? {
        switch self {
        case .waitingProvider: String(localized: "Waiting for provider…")
        case .loadingModel(let text): text ?? String(localized: "Loading the model…")
        case .waitingForModel: String(localized: "Waiting for another chat to finish…")
        default: nil
        }
    }
}

func effectiveGenerationPhase(for state: AgentState) -> GenerationPhaseKind {
    if let raw = state.generationPhase, let phase = GenerationPhaseKind(rawValue: raw) {
        return phase
    }
    if state.generating {
        if let progress = state.promptProgress, progress >= 0, progress < 1 {
            return .waitingProvider
        }
        return .working
    }
    return .idle
}

func canContinueGeneration(for state: AgentState) -> Bool {
    guard !state.generating else { return false }
    // The runtime owns the resume policy and always states it; a state without
    // it (an older runtime) offers no Continue rather than guessing from notice text.
    return state.canResumeGeneration ?? false
}

func hasLiveStreamingAnswerText(_ state: AgentState) -> Bool {
    state.streamingText?.containsNonWhitespace ?? false
}

/// Live StreamingRow paints failed/stopped chrome only while answer tokens remain.
/// When streamingText is cleared (typical for early provider failures), the durable
/// `Error:` / stopped system notice must stay visible — otherwise the failure
/// vanishes until the user leaves and re-enters the chat (phase resets to idle).
func showsLiveTerminalFailureChrome(for state: AgentState) -> Bool {
    switch effectiveGenerationPhase(for: state) {
    case .failed, .stopped:
        return hasLiveStreamingAnswerText(state)
    default:
        return false
    }
}

func resolveChatGenerationStatus(
    state: AgentState,
    mode: MokunSurfaceMode,
    streamingText: String?,
    streamingReasoning: String?,
    activeTool: String?,
    promptProgress: Double?
) -> ChatGenerationStatusKind {
    _ = streamingReasoning
    let phase = effectiveGenerationPhase(for: state)

    switch phase {
    case .failed:
        return .failed(message: state.generationNotice, errorKind: state.generationFailureKind)
    case .stopped:
        return .stopped(message: state.generationNotice)
    case .idle:
        return .hidden
    case .awaitingPermission:
        return .awaitingPermission
    case .awaitingInput:
        return .awaitingInput
    case .loadingModel:
        return .loadingModel(text: state.localEngine?.loadingText)
    case .waitingForModel:
        return .waitingForModel
    case .working, .waitingProvider, .compacting:
        break
    }

    if phase == .compacting {
        return .compacting
    }

    if let progress = promptProgress, progress >= 0, progress < 1 {
        return .prefill(percent: min(99, Int(progress * 100)), fraction: max(0, min(1, progress)))
    }
    if phase == .waitingProvider {
        return .waitingProvider
    }

    if let tool = activeTool?.trimmingCharacters(in: .whitespacesAndNewlines), !tool.isEmpty {
        return .activeTool(name: tool, label: generationActiveToolLabel(tool, mode: mode))
    }

    let hasStreamingText = streamingText?.containsNonWhitespace ?? false

    // Answer tokens are already on screen — no status chrome needed.
    if hasStreamingText {
        return .hidden
    }

    // Thinking / idle generation: keep the rotating microcopy (not "Composing reply…").
    if state.generating {
        return .whimsicalIdle
    }

    return .hidden
}

func liveWorkActivityPulseStatus(for state: AgentState, mode: MokunSurfaceMode) -> ChatGenerationStatusKind? {
    guard state.generating else { return nil }
    let status = resolveChatGenerationStatus(
        state: state,
        mode: mode,
        streamingText: state.streamingText,
        streamingReasoning: state.streamingReasoning,
        activeTool: state.activeTool,
        promptProgress: state.promptProgress
    )
    switch status {
    case .whimsicalIdle, .activeTool, .compacting, .waitingProvider, .loadingModel, .waitingForModel,
         .awaitingPermission, .awaitingInput:
        return status
    default:
        return nil
    }
}

func todoPlanLooksUnsynced(messages: [StoreMessage], todos: [TodoItem]) -> Bool {
    guard todos.isEmpty else { return false }
    return messages.contains { message in
        guard message.isTool, message.isError != true else { return false }
        return message.toolName?.lowercased() == "update_todo_list"
    }
}

/// Legacy: the runtime strips list markup when it stores a todo, so only rows
/// stored before that carry "- [x] 1. " prefixes. Structure only — a todo's
/// words (including status words) are never removed; the status is `status`.
func cleanTodoContent(_ raw: String) -> String {
    guard let marker = raw.range(
        of: #"^(?:[-*]\s+)?(?:\[[ xX\-]\]\s+)?(?:\d+[.)]\s+)?"#,
        options: .regularExpression
    ) else { return raw.trimmingCharacters(in: .whitespaces) }
    return String(raw[marker.upperBound...]).trimmingCharacters(in: .whitespaces)
}

/// A todo's status as shown: an item of an earlier submit that was left in progress reads as pending.
func effectiveTodoStatus(_ todo: TodoItem) -> String {
    TodoProgressPresentation(statuses: [todo.status], current: [todo.isCurrent]).statuses[0]
}

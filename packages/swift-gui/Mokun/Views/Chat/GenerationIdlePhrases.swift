// Chat/GenerationIdlePhrases.swift
// The rotating working line: phrase pools (`contracts/idle-phrase-pools.json`) and the picker.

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
let creativePhrases: [String] = [
    String(localized: "Summoning the muse…"), String(localized: "Dipping pen in inspiration…"),
    String(localized: "Words are finding their rhythm…"), String(localized: "Letting creativity flow…"),
    String(localized: "Weaving sentences together…"), String(localized: "Drafting with care…"),
    String(localized: "Trying an unexpected angle…"), String(localized: "Sketching in broad strokes first…"),
    String(localized: "Catching a spark before it fades…"), String(localized: "Listening for the cadence…"),
    String(localized: "Leaving room for a pleasant surprise…"), String(localized: "Polishing the opening line…"),
    String(localized: "Mixing familiar notes in a new way…"), String(localized: "Editing out the clichés…")
]

let explainPhrases: [String] = [
    String(localized: "Finding the clearest way to explain…"), String(localized: "Building an intuition bridge…"),
    String(localized: "Simplifying without losing the magic…"), String(localized: "Making the complex feel friendly…"),
    String(localized: "Choosing the right analogy…"), String(localized: "Translating from expert to human…"),
    String(localized: "Starting from the part that clicks…"), String(localized: "Peeling away the jargon…"),
    String(localized: "Picking an example that sticks…"), String(localized: "Showing the why before the how…"),
    String(localized: "Lining up the pieces in order…"), String(localized: "Turning abstraction into a picture…"),
    String(localized: "Keeping it crisp, not watered down…"), String(localized: "Checking what a fresh eye needs…"),
    String(localized: "Drawing the short path to “aha”…")
]

let debugPhrases: [String] = [
    String(localized: "Putting on detective hat…"), String(localized: "Following the trail of breadcrumbs…"),
    String(localized: "Narrowing down suspects…"), String(localized: "Reproducing the crime scene…"),
    String(localized: "Isolating the troublemaker…"), String(localized: "Checking the usual suspects…"),
    String(localized: "Reading between the stack frames…"), String(localized: "Dusting for subtle fingerprints…"),
    String(localized: "Asking the bug what it wants…"), String(localized: "Tracing the silent assumption…"),
    String(localized: "Checking where state went sideways…"), String(localized: "Turning on the workbench lamp…"),
    String(localized: "Comparing what ran with what we meant…"), String(localized: "Listening for the faint rattle…"),
    String(localized: "Following the thread to its knot…")
]

let designPhrases: [String] = [
    String(localized: "Sketching in pixels…"), String(localized: "Aligning things beautifully…"),
    String(localized: "Picking the perfect shade…"), String(localized: "Making it feel just right…"),
    String(localized: "Balancing form and function…"), String(localized: "Pixel-perfecting the details…"),
    String(localized: "Quieting the visual noise…"), String(localized: "Finding the calmer rhythm…"),
    String(localized: "Giving the interface a small exhale…"), String(localized: "Giving the type room to breathe…"),
    String(localized: "Checking contrast and hierarchy…"), String(localized: "Trimming anything that shouts…"),
    String(localized: "Lining up the invisible grid…"), String(localized: "Letting whitespace do the heavy lifting…"),
    String(localized: "Tuning the micro-details…"), String(localized: "Making the focal point unmistakable…")
]

let dataPhrases: [String] = [
    String(localized: "Crunching the numbers…"), String(localized: "Finding patterns in the noise…"),
    String(localized: "Letting the data tell its story…"), String(localized: "Tabulating insights…"),
    String(localized: "Running the mental spreadsheet…"), String(localized: "Correlating the evidence…"),
    String(localized: "Checking the outliers twice…"), String(localized: "Separating signal from static…"),
    String(localized: "Lining up the columns…"), String(localized: "Checking whether the trend holds…"),
    String(localized: "Turning rows into takeaways…"), String(localized: "Watching out for skewed averages…"),
    String(localized: "Grouping what belongs together…"), String(localized: "Sanity-checking the totals…"),
    String(localized: "Reading the shape of the curve…")
]

let planPhrases: [String] = [
    String(localized: "Sketching the blueprint…"), String(localized: "Thinking architecturally…"),
    String(localized: "Mapping the territory…"), String(localized: "Considering trade-offs…"),
    String(localized: "Drawing the big picture first…"), String(localized: "Laying foundations carefully…"),
    String(localized: "Ordering the steps cleanly…"), String(localized: "Checking what depends on what…"),
    String(localized: "Measuring twice before cutting…"), String(localized: "Spotting the tricky corners early…"),
    String(localized: "Keeping the first milestone small…"), String(localized: "Sorting must-haves from nice-to-haves…"),
    String(localized: "Checking the exit ramps…"), String(localized: "Turning a big ask into clear moves…"),
    String(localized: "Looking two turns ahead…")
]

let communicationPhrases: [String] = [
    String(localized: "Finding the right tone…"), String(localized: "Drafting diplomatically…"),
    String(localized: "Balancing warmth and clarity…"), String(localized: "Choosing words with care…"),
    String(localized: "Striking the right chord…"), String(localized: "Composing thoughtfully…"),
    String(localized: "Reading it out loud mentally…"), String(localized: "Keeping it clear and kind…"),
    String(localized: "Making the ask easy to answer…"), String(localized: "Trimming filler words…"),
    String(localized: "Putting the main point up front…"), String(localized: "Checking how it lands…"),
    String(localized: "Softening the sharp edges…"), String(localized: "Keeping it brief and respectful…")
]

let mathPhrases: [String] = [
    String(localized: "Carrying the one…"), String(localized: "Working through the logic…"),
    String(localized: "Solving step by step…"), String(localized: "Running mental calculations…"),
    String(localized: "Checking the math twice…"), String(localized: "Following the proof trail…"),
    String(localized: "Keeping track of the minus signs…"), String(localized: "Checking the units…"),
    String(localized: "Simplifying the fraction…"), String(localized: "Testing the boundary values…"),
    String(localized: "Writing out the neat derivation…"), String(localized: "Canceling out the extra terms…"),
    String(localized: "Verifying the order of magnitude…"), String(localized: "Closing the loop on the proof…")
]

let recipePhrases: [String] = [
    String(localized: "Preheating the idea oven…"), String(localized: "Measuring ingredients carefully…"),
    String(localized: "Letting the flavors mingle…"), String(localized: "Tasting as we go…"),
    String(localized: "Following the recipe of intuition…"), String(localized: "Seasoning to perfection…"),
    String(localized: "Checking what is in the pantry…"), String(localized: "Balancing sweet, salty, and bright…"),
    String(localized: "Timing the steps so nothing burns…"), String(localized: "Keeping the prep tidy…"),
    String(localized: "Tasting for a pinch of acid…"), String(localized: "Letting it rest a moment…"),
    String(localized: "Picking the simplest pan for the job…"), String(localized: "Plating the instructions clearly…")
]

let travelPhrases: [String] = [
    String(localized: "Unfolding the map…"), String(localized: "Charting the course…"),
    String(localized: "Exploring possibilities…"), String(localized: "Packing ideas for the journey…"),
    String(localized: "Checking all the routes…"), String(localized: "Finding the scenic path…"),
    String(localized: "Checking transfer times…"), String(localized: "Leaving breathing room in the itinerary…"),
    String(localized: "Looking for the neighborhood gems…"), String(localized: "Grouping stops so you walk less…"),
    String(localized: "Checking opening days and seasons…"), String(localized: "Keeping a rainy-day backup handy…"),
    String(localized: "Comparing train and flight times…"), String(localized: "Pinning the stops on the map…")
]

let healthPhrases: [String] = [
    String(localized: "Taking a mindful breath…"), String(localized: "Centering the response…"),
    String(localized: "Stretching toward an answer…"), String(localized: "Finding balance…"),
    String(localized: "Listening to the body of evidence…"), String(localized: "Flowing through ideas…"),
    String(localized: "Keeping the pace sustainable…"), String(localized: "Focusing on small, steady habits…"),
    String(localized: "Checking recovery as well as effort…"), String(localized: "Grounding advice in clear evidence…"),
    String(localized: "Keeping it practical for real days…"), String(localized: "Checking what fits your routine…"),
    String(localized: "Listening for the gentle next step…"), String(localized: "Clearing away the hype…")
]

let musicPhrases: [String] = [
    String(localized: "Finding the right tempo…"), String(localized: "Harmonizing ideas…"),
    String(localized: "Tuning into the right frequency…"), String(localized: "Composing the answer…"),
    String(localized: "Building to the chorus…"), String(localized: "Mixing the tracks of thought…"),
    String(localized: "Listening for the groove…"), String(localized: "Checking the chord progression…"),
    String(localized: "Letting the melody breathe…"), String(localized: "Balancing bass and treble…"),
    String(localized: "Counting in: one, two, three…"), String(localized: "Warming up the instruments…"),
    String(localized: "Finding the hook that stays…"), String(localized: "Setting the dynamics…")
]

let performancePhrases: [String] = [
    String(localized: "Profiling the thought process…"), String(localized: "Optimizing for clarity…"),
    String(localized: "Reducing cognitive overhead…"), String(localized: "Finding the hot path…"),
    String(localized: "Trimming unnecessary cycles…"), String(localized: "Caching the insight…"),
    String(localized: "Measuring before optimizing…"), String(localized: "Hunting down hidden allocations…"),
    String(localized: "Checking what runs on every frame…"), String(localized: "Spotting the real bottleneck…"),
    String(localized: "Skipping work that is already done…"), String(localized: "Shaving off the milliseconds…"),
    String(localized: "Keeping the fast path lean…"), String(localized: "Watching memory stay calm…")
]

let testPhrases: [String] = [
    String(localized: "Asserting correctness…"), String(localized: "Running mental test suite…"),
    String(localized: "Checking edge cases…"), String(localized: "Verifying assumptions…"),
    String(localized: "Green-lighting the logic…"), String(localized: "Coverage: thinking…"),
    String(localized: "Trying the empty input first…"), String(localized: "Poking the off-by-one corners…"),
    String(localized: "Checking that failures fail loudly…"), String(localized: "Making sure nothing broke nearby…"),
    String(localized: "Testing the path nobody expects…"), String(localized: "Checking the happy path and the rainy one…"),
    String(localized: "Keeping assertions sharp…"), String(localized: "Re-running to be sure it is not luck…")
]

let aiPhrases: [String] = [
    String(localized: "Thinking about thinking…"), String(localized: "Meta-cognition engaged…"),
    String(localized: "Layers of abstraction activating…"), String(localized: "Tokens aligning meaningfully…"),
    String(localized: "Attention mechanisms focusing…"), String(localized: "Inference in progress…"),
    String(localized: "Weighing the next token carefully…"), String(localized: "Keeping context sharp…"),
    String(localized: "Checking grounding before replying…"), String(localized: "Letting the context window breathe…"),
    String(localized: "Aligning intent with output…"), String(localized: "Separating signal from probability…"),
    String(localized: "Keeping the reasoning chain tidy…"), String(localized: "Checking that the answer actually helps…")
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

func stablePhraseSeed(_ text: String) -> Int {
    text.unicodeScalars.reduce(17) { partial, scalar in
        (partial &* 31 &+ Int(scalar.value)) & 0x7fffffff
    }
}

/// `contracts/idle-phrase-picker.json`: wrapping integer arithmetic over Unix seconds, so every
/// client that rotates phrases shows the same one at the same instant.
func generationPhraseIndex(at date: Date, count: Int, seed: Int) -> Int {
    guard count > 0 else { return 0 }
    let bucket = Int((date.timeIntervalSince1970 / generationIdlePhraseCycleDuration).rounded(.down))
    return ((bucket &* 1_103_515_245 &+ seed &* 12_345) & 0x7fffffff) % count
}

func generationIdlePhrase(
    at date: Date,
    mode: MokunSurfaceMode = .code,
    submitTopic: SubmitTopic? = nil
) -> String {
    if let submitTopic {
        let themed = topicPhrases(submitTopic)
        if !themed.isEmpty {
            let idx = generationPhraseIndex(
                at: date,
                count: themed.count,
                seed: stablePhraseSeed(submitTopic.rawValue)
            )
            return themed[idx]
        }
    }

    let phrases = mode == .chat ? chatGeneralPhrases : codeGeneralPhrases
    let idx = generationPhraseIndex(
        at: date,
        count: phrases.count,
        seed: mode == .chat ? 7_331 : 19_991
    )
    return phrases[idx]
}

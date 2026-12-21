package app.mokun.companion.chat.rail

import app.mokun.client.wire.PresentationKind
import app.mokun.client.wire.Todo
import app.mokun.client.wire.TurnStepSnapshot

/** What the running turn waits for or does besides its steps, from the runtime's `generationPhase`. */
internal enum class LiveStatus {
    Compacting, WaitingProvider, AwaitingPermission, AwaitingInput, Idle, Composing;

    /** The status that only says the run is busy: the line shows the thought clock or "Working" for it. */
    val isIdlePlaceholder: Boolean get() = this == Idle || this == Composing

    val isWait: Boolean get() = this == AwaitingPermission || this == AwaitingInput

    companion object {
        fun of(generationPhase: String?, streamingText: String?): LiveStatus = when (generationPhase) {
            "awaiting_permission" -> AwaitingPermission
            "awaiting_input" -> AwaitingInput
            "compacting" -> Compacting
            "waiting_provider" -> WaitingProvider
            else -> if (streamingText.isNullOrEmpty()) Idle else Composing
        }
    }
}

/** The plan item a live turn works on: "4/7" and its words. */
internal data class LivePlanItem(val position: Int, val total: Int, val content: String) {
    companion object {
        /** Null when no item is in progress (no plan, or a plan the run has settled). */
        fun of(todos: List<Todo>?): LivePlanItem? {
            if (todos.isNullOrEmpty()) return null
            val index = todos.indexOfFirst { it.status == "in_progress" && it.current != false }
            if (index < 0) return null
            val content = todos[index].content.trim()
            return if (content.isEmpty()) null else LivePlanItem(index + 1, todos.size, content)
        }
    }
}

/** What the running turn's line names now. A value, so a line that leaves is drawn from what it said. */
internal data class LiveWords(
    val waitStatus: LiveStatus?,
    val plan: LivePlanItem?,
    val runningTool: TurnStepSnapshot?,
    /** The thought in flight: the line says how long it has run, never what it says. */
    val runningThought: TurnStepSnapshot?,
    val status: LiveStatus?,
) {
    enum class Kind { Wait, Plan, Tool, Thought, Status, Working }

    /** A wait for the person outranks what runs: the card below says what to decide. */
    val kind: Kind
        get() = when {
            waitStatus != null -> Kind.Wait
            plan != null -> Kind.Plan
            runningTool != null -> Kind.Tool
            runningThought != null -> Kind.Thought
            status != null && !status.isIdlePlaceholder -> Kind.Status
            else -> Kind.Working
        }

    companion object {
        fun of(steps: List<TurnStepSnapshot>, status: LiveStatus?, plan: LivePlanItem?): LiveWords = LiveWords(
            waitStatus = status?.takeIf { it.isWait },
            plan = plan,
            runningTool = steps.lastOrNull { it.kind == PresentationKind.Tool && it.isInFlight },
            runningThought = steps.lastOrNull { it.kind == PresentationKind.Thinking && it.isInFlight },
            status = status,
        )
    }
}

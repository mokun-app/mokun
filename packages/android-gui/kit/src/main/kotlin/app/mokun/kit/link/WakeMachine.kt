package app.mokun.kit.link

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/** Why a surface refused the connection, as the proxy in front of a code runtime answers it. */
public sealed interface SurfaceRefusal {
    public data object CodeChatsDisabled : SurfaceRefusal
    public data object RuntimeNotRunning : SurfaceRefusal
    public data object RuntimeUnhealthy : SurfaceRefusal
    public data class Other(val status: Int) : SurfaceRefusal

    /** A runtime that can be started: the wake request is worth sending. */
    public val isStartable: Boolean get() = this == RuntimeNotRunning || this == RuntimeUnhealthy

    public companion object {
        /** Only the proxy's own three answers are classified; an unknown 403 or 503 is [Other]. */
        public fun decode(status: Int, body: String): SurfaceRefusal =
            when (status to errorCode(body)) {
                403 to "code_chats_disabled" -> CodeChatsDisabled
                503 to "runtime_not_running" -> RuntimeNotRunning
                503 to "runtime_unhealthy" -> RuntimeUnhealthy
                else -> Other(status)
            }

        private fun errorCode(body: String): String? {
            val error = (parseObject(body)?.get("error") as? JsonPrimitive) ?: return null
            return if (error.isString) error.contentOrNull else null
        }
    }
}

/** The answer to `wakeCodeProject`: the computer starts that repo's code runtime. */
public enum class WakeAnswer {
    Live, Waking, Disabled, Unknown,

    /** An older computer that has no such method, or no answer at all. */
    Unsupported;

    public companion object {
        public fun decode(reply: String?, status: Int?): WakeAnswer {
            if (status != 200 || reply == null) return Unsupported
            val result = parseObject(reply)?.get("result") as? JsonObject ?: return Unsupported
            val raw = (result["status"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
            return when (raw) {
                "live" -> Live
                "waking" -> Waking
                "disabled" -> Disabled
                "unknown" -> Unknown
                else -> Unsupported
            }
        }
    }
}

/** Where a code chat's connection stands, as the main screen shows it. */
public enum class CodeSurfacePhase { Connecting, Starting, Live, Disabled, CouldNotStart, Unreachable }

/**
 * The wake-and-retry plan for a code surface that refuses with 503: ask the computer to start the runtime,
 * then retry with a growing pause until it answers or the wait is used up. Pure; the connection feeds it
 * each refusal and does what it says.
 */
public class CodeWakeMachine {
    public sealed interface Step {
        /** Ask the computer to start the runtime, then retry after [retryAfter] seconds. */
        public data class Wake(val retryAfter: Double) : Step
        public data class Retry(val after: Double) : Step
        public data class Finish(val phase: CodeSurfacePhase) : Step
    }

    public var attempts: Int = 0
        private set

    public fun onRefusal(refusal: SurfaceRefusal): Step =
        when (refusal) {
            SurfaceRefusal.CodeChatsDisabled -> Step.Finish(CodeSurfacePhase.Disabled)
            is SurfaceRefusal.Other -> Step.Finish(CodeSurfacePhase.Unreachable)
            SurfaceRefusal.RuntimeNotRunning, SurfaceRefusal.RuntimeUnhealthy -> {
                attempts += 1
                if (attempts > MAX_ATTEMPTS) {
                    Step.Finish(CodeSurfacePhase.CouldNotStart)
                } else {
                    val pause = pause(attempts)
                    if (attempts % REWAKE_EVERY == 1) Step.Wake(pause) else Step.Retry(pause)
                }
            }
        }

    /** What the wake request answered: `disabled` and `unknown` end the wait, anything else keeps it. */
    public fun afterWake(answer: WakeAnswer): CodeSurfacePhase? =
        when (answer) {
            WakeAnswer.Disabled -> CodeSurfacePhase.Disabled
            WakeAnswer.Unknown, WakeAnswer.Unsupported -> CodeSurfacePhase.CouldNotStart
            WakeAnswer.Live, WakeAnswer.Waking -> null
        }

    public fun reset() {
        attempts = 0
    }

    public companion object {
        public const val MAX_ATTEMPTS: Int = 15
        public const val REWAKE_EVERY: Int = 5

        /** Pause before attempt n: 1, 2, 3, 4 s, then 5 s while the runtime is still starting. */
        public fun pause(afterAttempt: Int): Double = afterAttempt.coerceIn(1, 5).toDouble()
    }
}

internal fun parseObject(text: String): JsonObject? =
    runCatching { Json.parseToJsonElement(text).jsonObject }.getOrNull()

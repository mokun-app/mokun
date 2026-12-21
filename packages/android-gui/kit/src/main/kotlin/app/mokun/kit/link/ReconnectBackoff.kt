package app.mokun.kit.link

import kotlin.math.min
import kotlin.math.max
import kotlin.math.pow

/**
 * The pause before the next reconnect attempt: doubling from two seconds up to a ceiling, spread by jitter so
 * phones that lost the same computer together do not knock on it in step.
 */
public object ReconnectBackoff {
    public const val CEILING_SECONDS: Double = 20.0
    public const val JITTER_FRACTION: Double = 0.2

    /** [attempt] counts failures so far (1 = first retry); [unit] is a uniform random number in 0..1. */
    public fun delay(attempt: Int, unit: Double): Double {
        val steps = min(max(attempt, 1), 8)
        val base = min(CEILING_SECONDS, 2.0.pow(steps))
        return base * (1 + JITTER_FRACTION * (2 * unit.coerceIn(0.0, 1.0) - 1))
    }
}

package app.mokun.kit.speech

import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/** What the being in talk mode is doing; [Idle] is the being before a conversation runs or while it stands still. */
public enum class TalkBeingPhase {
    Idle,
    Listening,
    Thinking,
    Speaking,
    Interrupted,
    ;

    public companion object {
        public fun of(state: TalkState): TalkBeingPhase = when (state.phase) {
            TalkPhase.Listening -> if (state.interrupted) Interrupted else Listening
            TalkPhase.Thinking -> Thinking
            TalkPhase.Speaking -> Speaking
            TalkPhase.Starting, TalkPhase.Paused, TalkPhase.Failed, TalkPhase.Ended -> Idle
        }
    }
}

/**
 * One instant of the being: every number the drawing needs, in design units of the 210-unit orb. A pure
 * function of phase, time and level; the numbers are those of `TalkBeingPose.swift`, so every client shows the
 * same being.
 */
public data class TalkBeingPose(
    /** CSS-style `border-radius` percentages: horizontal TL TR BR BL, then vertical TL TR BR BL. */
    val radii: List<Double> = MORPH_A,
    val bodyX: Double = 1.0,
    val bodyY: Double = 1.0,
    /** A held scale: the interrupted being is smaller and still. */
    val held: Double = 1.0,
    /** Radians. */
    val tilt: Double = 0.0,
    val eyeHeight: Double = 20.0,
    val eyeLift: Double = 7.0,
    val lookX: Double = 0.0,
    val lookY: Double = 0.0,
    val blink: Double = 1.0,
    val rings: List<Ring> = List(2) { Ring(1.0, 0.0) },
    val bubbles: List<Bubble> = List(3) { Bubble(1.0, 0.0, 0.0) },
    /** 0: no sheen; [sheenProgress] (0..1) is where the band is on its way across. */
    val sheen: Double = 0.0,
    val sheenProgress: Double = 0.0,
) {
    public data class Ring(val scale: Double, val opacity: Double)

    public data class Bubble(val scale: Double, val opacity: Double, val rise: Double)

    /** The pose [amount] of the way from this one to [other]: phase changes settle instead of jumping. */
    public fun mixed(other: TalkBeingPose, amount: Double): TalkBeingPose {
        fun mix(a: Double, b: Double) = a + (b - a) * amount
        return TalkBeingPose(
            radii = radii.zip(other.radii, ::mix),
            bodyX = mix(bodyX, other.bodyX),
            bodyY = mix(bodyY, other.bodyY),
            held = mix(held, other.held),
            tilt = mix(tilt, other.tilt),
            eyeHeight = mix(eyeHeight, other.eyeHeight),
            eyeLift = mix(eyeLift, other.eyeLift),
            lookX = mix(lookX, other.lookX),
            lookY = mix(lookY, other.lookY),
            blink = mix(blink, other.blink),
            rings = rings.zip(other.rings) { a, b -> Ring(mix(a.scale, b.scale), mix(a.opacity, b.opacity)) },
            bubbles = bubbles.zip(other.bubbles) { a, b -> Bubble(mix(a.scale, b.scale), mix(a.opacity, b.opacity), mix(a.rise, b.rise)) },
            sheen = mix(sheen, other.sheen),
            sheenProgress = other.sheenProgress,
        )
    }

    public companion object {
        private val MORPH_A = listOf(48.0, 52.0, 55.0, 45.0, 50.0, 46.0, 54.0, 50.0)
        private val MORPH_B = listOf(55.0, 45.0, 48.0, 52.0, 45.0, 55.0, 45.0, 55.0)
        private val MORPH_C = listOf(45.0, 55.0, 52.0, 48.0, 55.0, 48.0, 52.0, 45.0)

        /** One round of a thought bubble or a ring, in seconds. @provenance design */
        private const val THOUGHT_PERIOD = 2.4

        /** One pass of the light band, in seconds. @provenance design */
        private const val SHEEN_PERIOD = 2.2
        private val THOUGHT_DELAYS = listOf(0.0, 0.4, 0.8)
        private val RING_DELAYS = listOf(0.0, 1.2)

        /** The pose at [t] seconds on any steady clock. Without a [level] a speaking being moves to a rhythm of its own. */
        public fun of(phase: TalkBeingPhase, t: Double, level: Double?, reducedMotion: Boolean): TalkBeingPose {
            val held = still(phase)
            if (reducedMotion) {
                // The phase reads through a held pose: thinking looks up-right and keeps its bubbles.
                return if (phase != TalkBeingPhase.Thinking) held else held.copy(lookX = 7.0, lookY = -3.0, bubbles = List(3) { Bubble(1.0, 1.0, 0.0) })
            }
            val alive = held.copy(
                radii = morph(t, if (phase == TalkBeingPhase.Speaking) 3.0 else 9.0),
                blink = if (phase == TalkBeingPhase.Thinking) 1.0 else blink(t),
                rings = if (phase == TalkBeingPhase.Listening || phase == TalkBeingPhase.Interrupted) RING_DELAYS.map { ring(t, it) } else held.rings,
            )
            return when (phase) {
                TalkBeingPhase.Idle, TalkBeingPhase.Listening -> (1 + 0.04 * wave(t, 4.0)).let { alive.copy(bodyX = it, bodyY = it) }
                TalkBeingPhase.Thinking -> alive.pondering(t)
                TalkBeingPhase.Speaking -> alive.voiced(t, level)
                TalkBeingPhase.Interrupted -> alive
            }
        }

        private fun still(phase: TalkBeingPhase): TalkBeingPose = when (phase) {
            TalkBeingPhase.Idle -> TalkBeingPose()
            TalkBeingPhase.Listening -> TalkBeingPose(eyeHeight = 22.0, eyeLift = 9.0)
            TalkBeingPhase.Thinking -> TalkBeingPose(eyeHeight = 16.0, eyeLift = 13.0)
            TalkBeingPhase.Speaking -> TalkBeingPose(eyeHeight = 26.0, eyeLift = 7.0)
            TalkBeingPhase.Interrupted -> TalkBeingPose(eyeHeight = 30.0, eyeLift = 6.0, held = 0.86)
        }

        private fun TalkBeingPose.pondering(t: Double): TalkBeingPose {
            val swing = sample(cycle(t, 3.6), 0.0 to 0.0, 0.45 to 1.0, 0.55 to 1.0, 1.0 to 0.0)
            return copy(
                tilt = (-6 + 12 * wave(t, 3.6)) * PI / 180,
                lookX = -7 + 14 * swing,
                lookY = -3 * swing,
                sheen = 1.0,
                sheenProgress = cycle(t, SHEEN_PERIOD),
                bubbles = THOUGHT_DELAYS.map { thought(t, it) },
            )
        }

        private fun TalkBeingPose.voiced(t: Double, level: Double?): TalkBeingPose {
            if (level != null) {
                val l = level.coerceIn(0.0, 1.0)
                val alternate = 0.02 * l * sin(t * 7)
                return copy(bodyX = 1 + 0.10 * l + alternate, bodyY = 1 + 0.06 * l - alternate)
            }
            val u = cycle(t, 0.9)
            return copy(
                bodyX = sample(u, 0.0 to 1.0, 0.2 to 1.08, 0.45 to 1.02, 0.7 to 1.1, 1.0 to 1.0),
                bodyY = sample(u, 0.0 to 1.0, 0.2 to 1.02, 0.45 to 1.07, 0.7 to 1.04, 1.0 to 1.0),
            )
        }

        internal fun easeInOut(x: Double): Double = x * x * (3 - 2 * x)

        private fun easeOut(x: Double): Double = 1 - (1 - x) * (1 - x)

        /** Position in a looping animation, 0..1, for a clock that started [delay] seconds late. */
        private fun cycle(t: Double, period: Double, delay: Double = 0.0): Double = (t - delay).mod(period) / period

        /** A value read off keyframes, eased between each pair like CSS `ease-in-out`. */
        private fun sample(u: Double, vararg stops: Pair<Double, Double>): Double {
            if (u <= stops.first().first) return stops.first().second
            for (i in 1 until stops.size) {
                val (fromAt, from) = stops[i - 1]
                val (toAt, to) = stops[i]
                if (u <= toAt) return from + (to - from) * easeInOut((u - fromAt) / (toAt - fromAt))
            }
            return stops.last().second
        }

        /** 0, 1, 0 once per period. */
        private fun wave(t: Double, period: Double): Double = sample(cycle(t, period), 0.0 to 0.0, 0.5 to 1.0, 1.0 to 0.0)

        internal fun morph(t: Double, period: Double): List<Double> {
            val u = cycle(t, period)
            return MORPH_A.indices.map { sample(u, 0.0 to MORPH_A[it], 1.0 / 3 to MORPH_B[it], 2.0 / 3 to MORPH_C[it], 1.0 to MORPH_A[it]) }
        }

        /** Eyes close briefly every five seconds. */
        private fun blink(t: Double): Double = sample(cycle(t, 5.0), 0.0 to 1.0, 0.92 to 1.0, 0.95 to 0.1, 1.0 to 1.0)

        private fun ring(t: Double, delay: Double): Ring {
            val u = easeOut(cycle(t, THOUGHT_PERIOD, delay))
            return Ring(0.9 + 0.6 * u, 0.5 * (1 - u))
        }

        private fun thought(t: Double, delay: Double): Bubble {
            val u = cycle(t, THOUGHT_PERIOD, delay)
            return Bubble(
                scale = sample(u, 0.0 to 0.3, 0.25 to 1.0, 0.7 to 1.0, 1.0 to 1.1),
                opacity = sample(u, 0.0 to 0.0, 0.25 to 1.0, 0.7 to 1.0, 1.0 to 0.0),
                rise = sample(u, 0.0 to 0.0, 0.7 to 0.0, 1.0 to -6.0),
            )
        }
    }
}

/**
 * Carries what a single frame cannot know: the pose to settle from after a phase change, and the level
 * smoothed so the shape follows the voice without flicker.
 */
public class TalkBeingDynamics {
    private var phase: TalkBeingPhase? = null
    private var settleFrom: TalkBeingPose? = null
    private var switchedAt = 0.0
    private var latest: TalkBeingPose? = null
    private var smoothed = 0.0
    private var lastTime: Double? = null

    public fun pose(phase: TalkBeingPhase, t: Double, level: Double?, reducedMotion: Boolean): TalkBeingPose {
        if (reducedMotion) {
            // A held pose has no clock to settle on.
            settleFrom = null
            this.phase = phase
            return TalkBeingPose.of(phase, t, null, reducedMotion = true)
        }
        follow(level, t)
        val fresh = TalkBeingPose.of(phase, t, level?.let { smoothed }, reducedMotion = false)
        if (this.phase != null && this.phase != phase) {
            settleFrom = latest
            switchedAt = t
        }
        this.phase = phase
        val f = (t - switchedAt) / SETTLE_SECONDS
        if (f >= 1) settleFrom = null
        return (settleFrom?.mixed(fresh, TalkBeingPose.easeInOut(f.coerceAtLeast(0.0))) ?: fresh).also { latest = it }
    }

    private fun follow(level: Double?, t: Double) {
        val dt = lastTime?.let { (t - it).coerceAtLeast(0.0) } ?: 0.0
        lastTime = t
        val target = level?.coerceIn(0.0, 1.0) ?: 0.0
        smoothed += (target - smoothed) * (1 - exp(-dt / if (target > smoothed) ATTACK_SECONDS else RELEASE_SECONDS))
    }

    private companion object {
        /** The `standard` step of `contracts/motion.json`. @provenance contract */
        const val SETTLE_SECONDS = 0.18

        /** How fast the shape follows a louder and a quieter voice. @provenance design */
        const val ATTACK_SECONDS = 0.04
        const val RELEASE_SECONDS = 0.12
    }
}

// GENERATED from contracts/motion.json by scripts/design/generate-motion.mjs — do not edit; run `npm run motion:generate`.

package app.mokun.design.tokens

/** A timed step: length in ms and a CSS cubic-bezier (x1, y1, x2, y2). */
public data class TimedStep(val durationMs: Int, val x1: Float, val y1: Float, val x2: Float, val y2: Float)

/** A spring: SwiftUI response (s) and damping fraction; `stiffness` is the Compose value, (2π / response)². */
public data class SpringTokens(val response: Float, val damping: Float, val stiffness: Float, val settleMs: Int)

/** The slide of a line of text replaced in place; blur and offsets in dp. */
public data class SlidePhase(val durationMs: Int, val delayMs: Int, val x1: Float, val y1: Float, val x2: Float, val y2: Float, val offset: Float, val blur: Float)

/** The numbers of `contracts/motion.json`. */
public object MotionTokens {
    public val quick: TimedStep = TimedStep(120, 0.0f, 0.0f, 0.58f, 1.0f)
    public val standard: TimedStep = TimedStep(180, 0.42f, 0.0f, 0.58f, 1.0f)
    public val fade: TimedStep = TimedStep(350, 0.0f, 0.0f, 0.58f, 1.0f)
    public val zoom: TimedStep = TimedStep(280, 0.42f, 0.0f, 0.58f, 1.0f)
    public val pressSpring: SpringTokens = SpringTokens(0.22f, 0.7f, 815.67f, 248)
    public val sendSpring: SpringTokens = SpringTokens(0.34f, 0.82f, 341.509f, 341)
    public const val PressScale: Float = 0.97f
    public const val AppearRise: Float = 4.0f
    public val AppearStep: TimedStep = quick
    public val SwapStep: TimedStep = quick
    public const val AliveBreathPeriodS: Float = 2.8f
    public const val AliveMinOpacity: Float = 0.25f
    public const val AliveCaretPeriodS: Float = 1.6f
    public val SlideOut: SlidePhase = SlidePhase(200, 0, 0.4f, 0.0f, 1.0f, 1.0f, 6.0f, 2.0f)
    public val SlideIn: SlidePhase = SlidePhase(620, 140, 0.16f, 1.0f, 0.3f, 1.0f, 8.0f, 3.0f)
}

package app.mokun.kit.notify

/** The ongoing notice while a run works in the background (NOT-4): when it runs and how far it says it is. */
public object RunNotice {
    /** One plan item as the notice reads it. */
    public data class Step(val status: String, val isCurrent: Boolean)

    /** [done] of [total] plan steps; null when the plan is empty, so the bar is indeterminate. */
    public data class Progress(val done: Int, val total: Int)

    public fun progress(steps: List<Step>): Progress? {
        val current = steps.filter { it.isCurrent }
        if (current.isEmpty()) return null
        return Progress(current.count { it.status == "completed" || it.status == "cancelled" }, current.size)
    }

    public enum class ServiceAction { Start, Stop, Keep }

    /** The facts the service decision reads. */
    public data class Facts(
        val enabled: Boolean,
        val runningChats: Int,
        val appVisible: Boolean,
        val serviceRunning: Boolean,
        /** The service ended without the app asking (the person stopped it in the system) during this run. */
        val endedBySystem: Boolean,
    )

    /**
     * The service starts only while the app is visible (the system refuses it otherwise), is never started
     * again after the person ended it during the same run, and stops with the run or with its setting.
     */
    public fun decide(f: Facts): ServiceAction = when {
        f.serviceRunning && (!f.enabled || f.runningChats == 0) -> ServiceAction.Stop
        !f.serviceRunning && f.enabled && f.runningChats > 0 && f.appVisible && !f.endedBySystem -> ServiceAction.Start
        else -> ServiceAction.Keep
    }
}

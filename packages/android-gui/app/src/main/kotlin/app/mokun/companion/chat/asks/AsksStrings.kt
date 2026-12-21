package app.mokun.companion.chat.asks

import android.content.Context
import app.mokun.client.wire.HostKind
import app.mokun.companion.R

internal fun hostName(context: Context, kind: HostKind): String =
    context.getString(if (kind == HostKind.Pc) R.string.asks_host_pc else R.string.asks_host_mac)

/** The words of the line under an ask. */
internal fun AsksNotice.text(context: Context, kind: HostKind): String {
    val host = hostName(context, kind)
    return when (this) {
        AsksNotice.AnsweredElsewhere -> context.getString(R.string.asks_notice_answered_elsewhere, host)
        AsksNotice.AllowedOnlyOnce -> context.getString(R.string.asks_notice_allowed_once)
        is AsksNotice.Failed -> context.getString(R.string.asks_notice_failed, reason)
        AsksNotice.NoAnswer -> context.getString(R.string.asks_notice_no_answer, host)
        AsksNotice.InputNotReached -> context.getString(R.string.asks_notice_input_not_reached, host)
        is AsksNotice.PlanFailed -> context.getString(R.string.asks_plan_failed, reason)
    }
}

package app.mokun.companion.notify

import android.content.Context
import app.mokun.companion.R
import app.mokun.kit.notify.Notice
import app.mokun.kit.notify.NoticeKind
import app.mokun.kit.notify.NoticePlanner

/** Words for the notices the planner decides on, from string resources. */
class NoticeText(private val context: Context) {
    /** The sentence of the notice's kind alone: all a lock screen, and an incognito chat, may show. */
    fun kindLine(kind: NoticeKind): String = context.getString(
        when (kind) {
            NoticeKind.APPROVAL, NoticeKind.QUESTION, NoticeKind.AUTOMATION_WAITING -> R.string.notify_needs_you
            NoticeKind.RUN_DONE, NoticeKind.AUTOMATION_DONE -> R.string.notify_done
            NoticeKind.RUN_BLOCKED -> R.string.notify_blocked
            NoticeKind.RUN_FAILED, NoticeKind.AUTOMATION_FAILED -> R.string.notify_failed
        },
    )

    /** The title shown to someone looking at the whole notification. */
    fun title(notice: Notice): String = when (notice.kind) {
        NoticeKind.APPROVAL, NoticeKind.QUESTION, NoticeKind.AUTOMATION_WAITING -> context.getString(R.string.notify_needs_you)
        else -> notice.chatTitle ?: context.getString(R.string.notify_brand)
    }

    /** The body, at most [NoticePlanner.BODY_LIMIT] characters. */
    fun body(notice: Notice): String {
        val name = notice.chatTitle
        val text = when (notice.kind) {
            NoticeKind.APPROVAL ->
                name?.let { context.getString(R.string.notify_approval_named, it) } ?: context.getString(R.string.notify_approval_other)
            NoticeKind.QUESTION ->
                name?.let { context.getString(R.string.notify_question_named, it) } ?: context.getString(R.string.notify_question_other)
            NoticeKind.AUTOMATION_WAITING ->
                context.getString(R.string.notify_automation_waiting, name.orEmpty(), notice.detail ?: context.getString(R.string.notify_permission))
            NoticeKind.RUN_DONE, NoticeKind.AUTOMATION_DONE -> context.getString(R.string.notify_done)
            NoticeKind.RUN_BLOCKED -> context.getString(R.string.notify_blocked)
            NoticeKind.RUN_FAILED, NoticeKind.AUTOMATION_FAILED -> notice.detail ?: context.getString(R.string.notify_failed)
        }
        return NoticePlanner.truncate(text).orEmpty()
    }
}

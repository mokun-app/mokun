package app.mokun.companion.drawer

import app.mokun.client.wire.ActivityStatus
import app.mokun.client.wire.SessionActivity

/** What a chat row says about the run behind it, most urgent first: a waiting ask, a running turn, a failure. */
enum class ActivityIndicator { Waiting, Running, Failed }

fun SessionActivity.indicator(): ActivityIndicator? = when (status) {
    ActivityStatus.WaitingPermission, ActivityStatus.WaitingInput -> ActivityIndicator.Waiting
    ActivityStatus.Running -> ActivityIndicator.Running
    ActivityStatus.Failed -> ActivityIndicator.Failed
    ActivityStatus.Idle -> if (generating) ActivityIndicator.Running else null
}

/** The most urgent indicator among several chats (a repo's row shows its chats' worst state). */
fun mostUrgent(ids: List<String>, activity: Map<String, SessionActivity>?): ActivityIndicator? =
    ids.mapNotNull { activity?.get(it)?.indicator() }.minOrNull()

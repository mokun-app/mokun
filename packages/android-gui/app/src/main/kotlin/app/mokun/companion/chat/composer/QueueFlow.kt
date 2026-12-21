package app.mokun.companion.chat.composer

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ComposerQueueItem
import app.mokun.design.haptics.Haptic
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/** One follow-up waiting for the running turn, as the list shows it. */
@Immutable
internal data class QueueRow(
    val key: String,
    /** Null on a legacy single-object queue: it can be removed but neither steered nor edited by id. */
    val id: String?,
    val text: String,
    val hasAttachments: Boolean,
    val steering: Boolean,
    val canSteer: Boolean,
    val steerable: Boolean,
    /** The computer's own reason this one cannot steer. */
    val blockedCaption: String?,
) {
    val canEdit: Boolean get() = id != null && !steering

    companion object {
        fun of(items: List<ComposerQueueItem>, pendingSteer: Set<String>): List<QueueRow> = items.mapIndexed { index, item ->
            val key = item.id ?: "legacy-$index"
            val steering = item.isSteering || key in pendingSteer
            QueueRow(
                key = key,
                id = item.id,
                text = item.text,
                hasAttachments = item.hasAttachments,
                steering = steering,
                canSteer = item.canSteer && key !in pendingSteer,
                steerable = item.isSteerable,
                blockedCaption = item.steerBlockedReason?.trim()?.takeIf { it.isNotEmpty() && !steering },
            )
        }
    }
}

/** Why a queue action did not go through, in the codes of the computer. */
@Immutable
internal data class QueueRefusal(val reason: String)

/** Steering, editing and removing the follow-ups queued while a turn runs; the computer owns the queue. */
internal class QueueFlow(private val link: ChatLink, private val haptics: MutableSharedFlow<Haptic>) {
    val pendingSteer = MutableStateFlow<Set<String>>(emptySet())
    val refusal = MutableStateFlow<QueueRefusal?>(null)

    suspend fun steer(row: QueueRow) {
        val id = row.id ?: return
        val sessionId = link.sessionId ?: return
        if (!row.canSteer) return
        haptics.tryEmit(Haptic.Tap)
        pendingSteer.update { it + row.key }
        refusal.value = null
        try {
            link.calls.steerQueued(sessionId, id)?.let { refusal.value = QueueRefusal(it) }
        } finally {
            pendingSteer.update { it - row.key }
        }
    }

    suspend fun remove(id: String?) {
        val sessionId = link.sessionId ?: return
        haptics.tryEmit(Haptic.Tap)
        link.calls.removeQueued(sessionId, id)?.let { refusal.value = QueueRefusal(it) }
    }

    suspend fun edit(id: String?, text: String) {
        val sessionId = link.sessionId ?: return
        link.calls.editQueued(sessionId, id, text)?.let { refusal.value = QueueRefusal(it) }
    }
}

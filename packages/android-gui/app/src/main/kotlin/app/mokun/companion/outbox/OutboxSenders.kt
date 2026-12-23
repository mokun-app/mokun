package app.mokun.companion.outbox

import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionState
import app.mokun.kit.outbox.OutboxQueue
import kotlinx.coroutines.flow.map

/** Sends a waiting message as the composer would have: its own id, to its own chat. */
fun CompanionActions.asOutboxSender(): OutboxSender = OutboxSender { item ->
    sendMessage(text = item.text, clientMessageId = item.id, sessionId = item.sessionId)
}

/**
 * What the connect order's "queued messages" step does once the surface is up: [surface] is
 * [OutboxQueue.CHAT] on the chat connection and the project id on a code connection.
 */
suspend fun OutboxStore.flushOver(surface: String, actions: CompanionActions): Int = flush(surface, actions.asOutboxSender())

/** The retry for what still waits although [connection] stands. */
suspend fun OutboxStore.retryOver(surface: String, connection: CompanionConnection) {
    sendWhileConnected(surface, connection.state.map { it == ConnectionState.Connected }, connection.actions.asOutboxSender())
}

package app.mokun.companion.designs

import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class CommentsUi(val comments: DesignComments = DesignComments(), val sending: Boolean = false, val failure: Failure? = null)

internal enum class Failure { NotSaved, NotSent }

/** The comments of the page on screen: loads them, saves a new one and sends it into the design's chat. */
internal class DesignCommentsModel(private val scope: CoroutineScope, private val calls: DesignCalls, val page: DesignPageRef, private val wholePageLabel: String) {
    private val _ui = MutableStateFlow(CommentsUi())
    private val sendIds = HashMap<String, String>()

    val ui: StateFlow<CommentsUi> = _ui.asStateFlow()

    init {
        scope.launch { calls.comments(page)?.let { loaded -> _ui.update { it.copy(comments = loaded) } } }
    }

    /** Saves [text] as a comment on the page and sends it to Mokun; false when it was not saved (the draft stays). A saved comment that did not reach Mokun stays in the list with its own Send. */
    fun submit(text: String, onSaved: () -> Unit) {
        val trimmed = text.trim()
        if (trimmed.isEmpty() || _ui.value.sending) return
        _ui.update { it.copy(sending = true, failure = null) }
        scope.launch {
            val before = _ui.value.comments.comments.map { it.id }.toSet()
            val saved = calls.addComment(page, _ui.value.comments.revision, trimmed, wholePageLabel)
            if (saved == null) {
                _ui.update { it.copy(sending = false, failure = Failure.NotSaved) }
                return@launch
            }
            _ui.update { it.copy(comments = saved) }
            onSaved()
            deliver(saved.comments.map { it.id }.filter { it !in before }.ifEmpty { null })
        }
    }

    fun resend(comment: DesignComment) {
        if (_ui.value.sending) return
        _ui.update { it.copy(sending = true, failure = null) }
        scope.launch { deliver(listOf(comment.id)) }
    }

    private suspend fun deliver(ids: List<String>?) {
        // A retry of the same send carries the same id, so it never reaches the chat twice.
        val sendId = sendIds.getOrPut(ids?.sorted()?.joinToString(",").orEmpty()) { UUID.randomUUID().toString() }
        when (val sent = calls.send(page, ids, sendId)) {
            is DesignSend.Sent -> _ui.update { it.copy(sending = false, comments = sent.comments ?: it.comments) }
            is DesignSend.Refused -> {
                _ui.update { it.copy(sending = false, failure = Failure.NotSent) }
                calls.comments(page)?.let { loaded -> _ui.update { it.copy(comments = loaded) } }
            }
        }
    }
}

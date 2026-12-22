package app.mokun.design.components

import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable

/**
 * The rows of a lazy list by their own ids. A lazy list crashes on a key it has seen, and the ids come from
 * the computer, where two chats may each hold a file of the same path; a repeated id gets a key of its own.
 */
fun <T> LazyListScope.keyedItemsIndexed(
    items: List<T>,
    key: (T) -> String,
    contentType: (T) -> Any? = { null },
    content: @Composable LazyItemScope.(Int, T) -> Unit,
) {
    val keys = uniqueKeys(items.map(key))
    itemsIndexed(items, key = { index, _ -> keys[index] }, contentType = { _, item -> contentType(item) }, itemContent = content)
}

/** [keyedItemsIndexed] for rows that do not need their place. */
fun <T> LazyListScope.keyedItems(items: List<T>, key: (T) -> String, contentType: (T) -> Any? = { null }, content: @Composable LazyItemScope.(T) -> Unit) =
    keyedItemsIndexed(items, key, contentType) { _, item -> content(item) }

/** The keys as they are, each later repeat with a counter behind it, so every row keeps its key while the list grows. */
internal fun uniqueKeys(keys: List<String>): List<String> {
    val seen = HashSet<String>(keys.size)
    return keys.map { key ->
        if (seen.add(key)) return@map key
        generateSequence(2) { it + 1 }.map { "$key#$it" }.first(seen::add)
    }
}

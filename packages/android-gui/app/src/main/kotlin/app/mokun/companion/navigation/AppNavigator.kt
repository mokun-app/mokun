package app.mokun.companion.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.snapshots.SnapshotStateList

/**
 * The back stack of the app's destinations. [Dest.Home] is always at the bottom, so popping never
 * empties it: the system's back leaves the app from there.
 */
class AppNavigator(initial: List<Dest> = listOf(Dest.Home)) {
    val stack: SnapshotStateList<Dest> = mutableStateListOf<Dest>().apply { addAll(initial.ifEmpty { listOf(Dest.Home) }) }

    val top: Dest get() = stack.last()

    /** Opens [dest]; a page replaces the open one, since at most one page is up. */
    fun push(dest: Dest) {
        if (dest is Dest.Page) stack.removeAll { it is Dest.Page }
        if (stack.last() != dest) stack.add(dest)
    }

    /** Closes the top destination; false when only Home is left (the caller leaves the app). */
    fun pop(): Boolean {
        if (stack.size <= 1) return false
        stack.removeAt(stack.lastIndex)
        return true
    }

    /** Back to Home, dropping everything above it. */
    fun popToHome() {
        while (stack.size > 1) stack.removeAt(stack.lastIndex)
    }

    companion object {
        val Saver: Saver<AppNavigator, Any> = listSaver(
            save = { navigator -> navigator.stack.map(DestCodec::encode) },
            restore = { saved -> AppNavigator(saved.mapNotNull(DestCodec::decode).takeIf { it.firstOrNull() == Dest.Home }.orEmpty()) },
        )
    }
}

@Composable
fun rememberAppNavigator(): AppNavigator = rememberSaveable(saver = AppNavigator.Saver) { AppNavigator() }

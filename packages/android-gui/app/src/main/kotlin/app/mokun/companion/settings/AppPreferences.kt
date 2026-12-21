package app.mokun.companion.settings

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update

/** Which ground the app draws on: the system's own choice, or one held fixed. */
enum class Appearance {
    System,
    Light,
    Dark,
    ;

    /** Whether the dark palette applies, given what the system currently is. */
    fun isDark(systemDark: Boolean): Boolean = when (this) {
        System -> systemDark
        Light -> false
        Dark -> true
    }
}

/** The size of chat prose in points, kept inside the range the settings slider offers. */
object ChatTextSize {
    const val MIN = 14
    const val MAX = 22
    const val DEFAULT = 17

    fun clamp(value: Int): Int = value.coerceIn(MIN, MAX)
}

/** What this phone keeps for itself: nothing here is sent to a computer. */
data class AppPrefs(
    val appearance: Appearance = Appearance.System,
    val chatTextSize: Int = ChatTextSize.DEFAULT,
    val haptics: Boolean = true,
)

/** The app's own settings of this phone, read as one stream and changed one value at a time. */
interface AppPreferences {
    val prefs: Flow<AppPrefs>

    suspend fun setAppearance(value: Appearance)

    suspend fun setChatTextSize(value: Int)

    suspend fun setHaptics(on: Boolean)
}

/** In memory, for tests and previews. */
class MemoryAppPreferences(initial: AppPrefs = AppPrefs()) : AppPreferences {
    private val state = MutableStateFlow(initial)
    override val prefs: Flow<AppPrefs> = state

    override suspend fun setAppearance(value: Appearance) = state.update { it.copy(appearance = value) }

    override suspend fun setChatTextSize(value: Int) = state.update { it.copy(chatTextSize = ChatTextSize.clamp(value)) }

    override suspend fun setHaptics(on: Boolean) = state.update { it.copy(haptics = on) }
}

/** On disk, in the app's own data store. A value this build does not know reads as its default. */
class StoredAppPreferences(private val store: DataStore<Preferences>) : AppPreferences {
    override val prefs: Flow<AppPrefs> = store.data.map { p ->
        AppPrefs(
            appearance = Appearance.entries.firstOrNull { it.name == p[APPEARANCE] } ?: Appearance.System,
            chatTextSize = ChatTextSize.clamp(p[TEXT_SIZE] ?: ChatTextSize.DEFAULT),
            haptics = p[HAPTICS] ?: true,
        )
    }

    override suspend fun setAppearance(value: Appearance) {
        store.edit { it[APPEARANCE] = value.name }
    }

    override suspend fun setChatTextSize(value: Int) {
        store.edit { it[TEXT_SIZE] = ChatTextSize.clamp(value) }
    }

    override suspend fun setHaptics(on: Boolean) {
        store.edit { it[HAPTICS] = on }
    }

    companion object {
        private val APPEARANCE = stringPreferencesKey("appearance")
        private val TEXT_SIZE = intPreferencesKey("chat_text_size")
        private val HAPTICS = booleanPreferencesKey("haptics")

        @Volatile private var shared: StoredAppPreferences? = null

        /** One store per process, as the library requires one data store per file. */
        fun of(context: Context): StoredAppPreferences = shared ?: synchronized(this) {
            shared ?: StoredAppPreferences(
                PreferenceDataStoreFactory.create(scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)) {
                    File(context.applicationContext.filesDir, "datastore/app.preferences_pb")
                },
            ).also { shared = it }
        }
    }
}

/** The phone's settings for the composition: the shell wraps the theme, the chat text and the haptics in it. */
@Composable
fun rememberAppPrefs(): AppPrefs {
    val context = LocalContext.current
    val flow = remember(context) { StoredAppPreferences.of(context).prefs }
    return flow.collectAsState(AppPrefs()).value
}

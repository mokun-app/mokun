package app.mokun.companion.notify

import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineScope
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import app.mokun.kit.contracts.NotificationLevels.Level
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update

/** Which notifications this phone posts: the computer's level, or one of its own. */
enum class NotifyChoice(val wire: String) {
    Computer("computer"),
    All("all"),
    Important("important"),
    Off("off"),
    ;

    /** The level the planner applies, given the computer's own `notificationLevel` setting. */
    fun level(computerSetting: String?): Level = when (this) {
        Computer -> Level.fromSetting(computerSetting)
        All -> Level.ALL
        Important -> Level.IMPORTANT
        Off -> Level.OFF
    }

    companion object {
        /** A missing or unknown value follows the computer. */
        fun of(wire: String?): NotifyChoice = entries.firstOrNull { it.wire == wire } ?: Computer
    }
}

data class NotifyPrefs(
    val choice: NotifyChoice = NotifyChoice.Computer,
    /** The ongoing notice (and its foreground service) while a run works. */
    val ongoingNotice: Boolean = true,
    /** The system prompt, or our sentence before it, was shown once. */
    val asked: Boolean = false,
)

/** What this phone keeps for itself about notifications; nothing here is sent to a computer. */
interface NotifyPreferences {
    val prefs: Flow<NotifyPrefs>

    suspend fun setChoice(choice: NotifyChoice)

    suspend fun setOngoingNotice(on: Boolean)

    suspend fun markAsked()
}

class MemoryNotifyPreferences(initial: NotifyPrefs = NotifyPrefs()) : NotifyPreferences {
    private val state = MutableStateFlow(initial)
    override val prefs: Flow<NotifyPrefs> = state

    override suspend fun setChoice(choice: NotifyChoice) = state.update { it.copy(choice = choice) }

    override suspend fun setOngoingNotice(on: Boolean) = state.update { it.copy(ongoingNotice = on) }

    override suspend fun markAsked() = state.update { it.copy(asked = true) }
}

class StoredNotifyPreferences(private val store: DataStore<Preferences>) : NotifyPreferences {
    override val prefs: Flow<NotifyPrefs> = store.data.map { p ->
        NotifyPrefs(NotifyChoice.of(p[CHOICE]), p[ONGOING] ?: true, p[ASKED] ?: false)
    }

    override suspend fun setChoice(choice: NotifyChoice) {
        store.edit { it[CHOICE] = choice.wire }
    }

    override suspend fun setOngoingNotice(on: Boolean) {
        store.edit { it[ONGOING] = on }
    }

    override suspend fun markAsked() {
        store.edit { it[ASKED] = true }
    }

    companion object {
        @Volatile private var shared: StoredNotifyPreferences? = null

        /** One store per process: two on the same file would corrupt it. */
        fun of(context: Context): StoredNotifyPreferences = shared ?: synchronized(this) {
            val app = context.applicationContext
            shared ?: StoredNotifyPreferences(
                PreferenceDataStoreFactory.create(scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)) { app.preferencesDataStoreFile("notify") },
            ).also { shared = it }
        }

        private val CHOICE = stringPreferencesKey("notifyChoice")
        private val ONGOING = booleanPreferencesKey("notifyOngoing")
        private val ASKED = booleanPreferencesKey("notifyAsked")
    }
}

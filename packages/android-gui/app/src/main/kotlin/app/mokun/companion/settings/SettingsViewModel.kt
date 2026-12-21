package app.mokun.companion.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.connection.ConnectionState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** How the computer on screen is reached, as the one row of Settings that names it says. */
enum class LinkStatus { Connected, Connecting, NotConnected }

data class SettingsUi(
    val computerName: String,
    val link: LinkStatus,
    val prefs: AppPrefs,
    val versionName: String,
    val build: Long,
    val hasNotices: Boolean,
) {
    /** `1.0 (12)`, the way the build is told apart. */
    val versionLine: String get() = "$versionName ($build)"
}

internal fun ConnectionState.link(): LinkStatus = when (this) {
    ConnectionState.Connected -> LinkStatus.Connected
    is ConnectionState.Connecting -> LinkStatus.Connecting
    ConnectionState.Idle -> LinkStatus.Connecting
    is ConnectionState.Stopped -> LinkStatus.NotConnected
}

/** What the page shows of the app itself; read once when the page opens. */
data class AppFacts(val versionName: String, val build: Long, val hasNotices: Boolean) {
    companion object
}

class SettingsViewModel(
    private val preferences: AppPreferences,
    computerName: String,
    state: Flow<ConnectionState>,
    facts: AppFacts,
) : ViewModel() {
    val ui: StateFlow<SettingsUi> = combine(preferences.prefs, state) { prefs, connection ->
        SettingsUi(computerName, connection.link(), prefs, facts.versionName, facts.build, facts.hasNotices)
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS),
        SettingsUi(computerName, LinkStatus.Connecting, AppPrefs(), facts.versionName, facts.build, facts.hasNotices),
    )

    fun setAppearance(value: Appearance) {
        viewModelScope.launch { preferences.setAppearance(value) }
    }

    fun setChatTextSize(value: Int) {
        viewModelScope.launch { preferences.setChatTextSize(value) }
    }

    fun setHaptics(on: Boolean) {
        viewModelScope.launch { preferences.setHaptics(on) }
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}

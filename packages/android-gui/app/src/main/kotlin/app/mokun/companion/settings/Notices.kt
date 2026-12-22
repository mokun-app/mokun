package app.mokun.companion.settings

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.components.MokunSheet
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/**
 * The open-source notices the build writes into the app's assets (`notices/third-party.txt`). A build
 * without the file has no licenses row: nothing is shown that leads nowhere.
 */
internal object Notices {
    const val ASSET = "notices/third-party.txt"

    fun exists(context: Context): Boolean = runCatching { context.assets.open(ASSET).close() }.isSuccess

    fun read(context: Context): String? = runCatching { context.assets.open(ASSET).bufferedReader().use { it.readText() } }.getOrNull()
}

@Composable
internal fun NoticesSheet(text: String?, onDismiss: () -> Unit) {
    MokunSheet(onDismiss, full = true) {
        Column(Modifier.fillMaxWidth().heightIn(max = NOTICES_MAX_HEIGHT).padding(horizontal = Space.s20, vertical = Space.s8).testTag("NoticesSheet")) {
            Text(stringResource(R.string.settings_licenses), Modifier.semantics { heading() }.padding(bottom = Space.s12), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(text.orEmpty(), style = MokunText.mono(TypeSize.caption, MokunTheme.colors.inkSecondary))
            }
        }
    }
}

private val NOTICES_MAX_HEIGHT = 560.dp

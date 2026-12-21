package app.mokun.companion

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.sp
import app.mokun.design.theme.MokunTheme
import app.mokun.design.theme.ProseFamily

/** The one quiet screen the empty app shows until the first feature lands. */
@Composable
fun PlaceholderScreen() {
    MokunTheme {
        Box(
            Modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).safeDrawingPadding(),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = stringResource(R.string.placeholder_title),
                style = TextStyle(fontFamily = ProseFamily, fontSize = 28.sp, color = MokunTheme.colors.inkSecondary),
            )
        }
    }
}

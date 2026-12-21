package app.mokun.design.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import app.mokun.design.tokens.TypeSize

/** The size a chat is read at: the person's setting on this phone, on top of the system's font scale. */
val LocalChatTextSize = compositionLocalOf { TypeSize.body }

/** The text styles of the chrome (system face, never capped) and of prose (Pagella). */
object MokunText {
    @Composable
    fun chrome(size: TextUnit = TypeSize.body, weight: FontWeight = FontWeight.Normal, color: Color = MokunTheme.colors.ink): TextStyle =
        TextStyle(fontFamily = FontFamily.Default, fontSize = size, fontWeight = weight, color = color, lineHeight = size * LINE_RATIO)

    @Composable
    fun prose(size: TextUnit = TypeSize.body, weight: FontWeight = FontWeight.Normal, color: Color = MokunTheme.colors.ink): TextStyle =
        TextStyle(fontFamily = ProseFamily, fontSize = size, fontWeight = weight, color = color, lineHeight = size * LINE_RATIO)

    @Composable
    fun mono(size: TextUnit = TypeSize.caption, color: Color = MokunTheme.colors.inkMuted): TextStyle =
        TextStyle(fontFamily = FontFamily.Monospace, fontSize = size, color = color, lineHeight = size * LINE_RATIO)

    /** Line height over font size of the phone's chrome. @provenance design */
    private const val LINE_RATIO = 1.3f
}

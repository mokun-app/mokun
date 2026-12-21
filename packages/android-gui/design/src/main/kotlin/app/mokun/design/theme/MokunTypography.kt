package app.mokun.design.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import app.mokun.design.R

/** Prose face: TeX Gyre Pagella, the open Palatino clone the other clients bundle. */
public val ProseFamily: FontFamily = FontFamily(
    Font(R.font.texgyrepagella_regular, FontWeight.Normal, FontStyle.Normal),
    Font(R.font.texgyrepagella_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.texgyrepagella_bold, FontWeight.Bold, FontStyle.Normal),
)

/** Icon face: the Phosphor glyphs, addressed by codepoint. */
public val PhosphorFamily: FontFamily = FontFamily(Font(R.font.phosphor))

/** Chrome and mono use the system faces; only prose is bundled. */
internal val MokunTypography: Typography = Typography().let { base ->
    base.copy(bodyLarge = TextStyle(fontFamily = ProseFamily, fontSize = 17.sp, lineHeight = 26.sp))
}

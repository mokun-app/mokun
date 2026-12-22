package app.mokun.companion.shell

import android.content.Context
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.contracts.WelcomeGreetings
import java.util.Calendar
import kotlin.random.Random

/** Draws one greeting line for the weekday and hour; chat drafts never draw a coder's line. */
object GreetingPicker {
    fun pick(context: Context, isCode: Boolean, now: Calendar = Calendar.getInstance(), random: Random = Random.Default): String? {
        val counts = WelcomeGreetings.Pool.entries.associateWith { pool -> lineCount(context, pool) }
        val surface = if (isCode) WelcomeGreetings.Surface.CODE else WelcomeGreetings.Surface.CHAT
        val lines = WelcomeGreetings.candidates(now.get(Calendar.DAY_OF_WEEK), now.get(Calendar.HOUR_OF_DAY), counts, surface)
        val line = lines.randomOrNull(random) ?: return null
        val id = context.resources.getIdentifier(line.resourceKey, "string", context.packageName)
        return if (id == 0) null else context.getString(id)
    }

    private fun lineCount(context: Context, pool: WelcomeGreetings.Pool): Int {
        var n = 0
        while (context.resources.getIdentifier(WelcomeGreetings.Line(pool, n + 1).resourceKey, "string", context.packageName) != 0) n++
        return n
    }
}

/** What an empty chat greets with: the cup and one line, drawn once per visit so a fresh chat reads like the other clients. */
@Composable
fun NewChatGreeting(isCode: Boolean, key: Any, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val line = remember(key) { GreetingPicker.pick(context, isCode) }
    Column(modifier.fillMaxWidth().padding(horizontal = Space.s24), Arrangement.spacedBy(Space.s14), Alignment.CenterHorizontally) {
        Image(painterResource(R.drawable.mokun_logo), null, Modifier.size(LOGO))
        if (line != null) Text(line, style = MokunText.prose(TypeSize.panelTitle, FontWeight.SemiBold, MokunTheme.colors.ink), textAlign = TextAlign.Center)
    }
}

/** @provenance design */
private val LOGO = 64.dp

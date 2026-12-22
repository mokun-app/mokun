package app.mokun.companion

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import kotlin.test.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Compose labels the dimmed ground behind a sheet with its own `close_sheet`, which the German catalog words as "Tabelle schließen". */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SheetLabelTest {
    private fun composeLabel(context: Context): String {
        val id = Class.forName("androidx.compose.ui.R\$string").getField("close_sheet").getInt(null)
        return context.getString(id)
    }

    @Test
    fun `the label of a sheet's ground is the app's word for closing in every language`() {
        val expected = mapOf("en-rUS" to "Close", "de" to "Schließen", "es" to "Cerrar", "fr" to "Fermer", "ja" to "閉じる", "b+zh+Hans" to "关闭")
        for ((tag, word) in expected) {
            RuntimeEnvironment.setQualifiers(tag)
            val context = ApplicationProvider.getApplicationContext<Context>()
            assertEquals(word, composeLabel(context), tag)
            assertEquals(context.getString(R.string.action_close), composeLabel(context), tag)
        }
    }
}

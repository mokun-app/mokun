package app.mokun.design.components

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.font.FontWeight
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.TypeSize

/** A confirmation: one title, one sentence, a way out and the action; [destructive] colours the action as a danger. */
@Composable
fun MokunDialog(
    title: String,
    confirmLabel: String,
    dismissLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    message: String? = null,
    destructive: Boolean = false,
    body: (@Composable () -> Unit)? = null,
) {
    val colors = MokunTheme.colors
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.panelBackground,
        title = { Text(title, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold)) },
        text = if (message != null || body != null) {
            {
                if (body != null) body() else Text(message.orEmpty(), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
            }
        } else {
            null
        },
        confirmButton = {
            TextButton(onClick = onConfirm) {
                Text(confirmLabel, style = MokunText.chrome(TypeSize.body, FontWeight.SemiBold, if (destructive) colors.danger else colors.ink))
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(dismissLabel, style = MokunText.chrome(TypeSize.body, color = colors.ink)) } },
    )
}

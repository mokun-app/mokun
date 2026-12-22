package app.mokun.companion.hosts

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.res.stringResource
import app.mokun.client.wire.HostKind
import app.mokun.companion.R

/** What the computer on screen is; copy that names it says "Mac" or "PC". */
val LocalHostKind = compositionLocalOf { HostKind.Mac }

private val HostKind.nounRes: Int get() = if (this == HostKind.Pc) R.string.host_noun_pc else R.string.host_noun_mac

/** The noun a sentence about a computer of this kind uses. */
fun HostKind.noun(context: Context): String = context.getString(nounRes)

@Composable
fun hostNoun(kind: HostKind = LocalHostKind.current): String = stringResource(kind.nounRes)

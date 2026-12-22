package app.mokun.companion.speech

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.components.MokunButton
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.speech.PauseReason
import app.mokun.kit.speech.TalkBeingPhase
import app.mokun.kit.speech.TalkNote
import app.mokun.kit.speech.TalkPhase
import app.mokun.kit.speech.TalkState
import app.mokun.kit.speech.TalkTurnPolicy

/** An answer this long (Latin-equivalent) is read as lyrics, with the being made smaller. */
private const val LONG_ANSWER_LENGTH = 120

/** The stage: the being, what it is doing, the person's last words, the answer as it is said, standing notes. */
@Composable
internal fun TalkStage(state: TalkState, level: () -> Float?, onInterrupt: () -> Unit, onResume: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val compact = TalkTurnPolicy.latinEquivalentLength(state.answer.joinToString(" ")) > LONG_ANSWER_LENGTH
    val canTap = state.phase == TalkPhase.Speaking
    val tapLabel = stringResource(R.string.talk_tap_to_interrupt)
    Column(
        modifier
            .fillMaxSize()
            .let { if (canTap) it.clickable(role = Role.Button, onClick = onInterrupt) else it }
            .semantics { if (canTap) onClick(tapLabel) { onInterrupt(); true } }
            .padding(horizontal = Space.s24, vertical = Space.s16),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = if (state.answer.isEmpty()) Arrangement.Center else Arrangement.Top,
    ) {
        TalkBeing(TalkBeingPhase.of(state), level, if (compact) 110.dp else 180.dp)
        val label = phaseLabel(state)
        Text(
            label,
            Modifier.padding(bottom = Space.s16).semantics { liveRegion = LiveRegionMode.Polite },
            style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, if (state.phase == TalkPhase.Listening) colors.accent else colors.inkMuted),
        )
        Captions(state)
        Notes(state, onResume)
    }
}

@Composable
private fun ColumnScope.Captions(state: TalkState) {
    val words = state.liveText.ifEmpty { state.lastUserText }
    if (words.isNotEmpty()) {
        Text(
            words, Modifier.padding(bottom = Space.s12),
            style = MokunText.chrome(TypeSize.callout, color = MokunTheme.colors.inkMuted), textAlign = TextAlign.Center, maxLines = 2,
        )
    }
    when {
        state.answer.isNotEmpty() -> Lyrics(state, Modifier.weight(1f, fill = false))
        state.phase == TalkPhase.Listening && state.lastUserText.isEmpty() && state.liveText.isEmpty() ->
            Text(
                stringResource(R.string.talk_greeting),
                style = MokunText.chrome(TypeSize.heading, color = MokunTheme.colors.inkMuted), textAlign = TextAlign.Center,
            )
    }
}

/** The answer's sentences: said ones fade, the one being said stands out, the ones to come wait. */
@Composable
private fun Lyrics(state: TalkState, modifier: Modifier) {
    val colors = MokunTheme.colors
    val list = rememberLazyListState()
    val reduced = LocalReducedMotion.current
    val focus = if (state.speakingIndex >= 0) state.speakingIndex else (state.heard - 1).coerceAtLeast(0)
    LaunchedEffect(focus, state.answer.size) {
        if (reduced) list.scrollToItem(focus) else list.animateScrollToItem(focus)
    }
    LazyColumn(modifier.fillMaxWidth(), list, verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        itemsIndexed(state.answer) { index, sentence ->
            val said = index < state.heard
            Text(
                sentence,
                Modifier.fillMaxWidth(),
                style = MokunText.prose(
                    TypeSize.heading,
                    if (index == state.speakingIndex) FontWeight.SemiBold else FontWeight.Normal,
                    if (index == state.speakingIndex) colors.ink else if (said) colors.inkMuted else colors.inkSecondary,
                ),
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun Notes(state: TalkState, onResume: () -> Unit) {
    val colors = MokunTheme.colors
    if (state.phase == TalkPhase.Paused) {
        Text(pauseText(state.pause), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), textAlign = TextAlign.Center)
        if (state.pause == PauseReason.RouteLost) MokunButton(stringResource(R.string.talk_resume), onResume, Modifier.padding(top = Space.s8))
    }
    if (state.phase == TalkPhase.Failed) {
        Text(failureText(state.failure), style = MokunText.chrome(TypeSize.caption, color = colors.warning), textAlign = TextAlign.Center)
        return
    }
    state.notes.forEach { note ->
        Text(
            noteText(note),
            Modifier.padding(top = Space.s8),
            style = MokunText.chrome(TypeSize.caption, color = if (note == TalkNote.SendFailed) colors.warning else colors.inkMuted),
            textAlign = TextAlign.Center,
        )
    }
}

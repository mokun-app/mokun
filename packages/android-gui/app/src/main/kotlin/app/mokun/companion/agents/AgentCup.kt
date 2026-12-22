package app.mokun.companion.agents

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import app.mokun.companion.R
import app.mokun.design.tokens.Space

/** A sub-agent's cup in its drink, the espresso when it names none this app has. Decorative: its name stands beside it. */
@Composable
fun AgentCup(icon: String?, modifier: Modifier = Modifier, side: Dp = Space.s24) =
    Image(painterResource(agentCupDrawable(icon)), null, modifier.size(side))

internal fun agentCupDrawable(icon: String?): Int = cups[icon?.trim()?.lowercase()] ?: R.drawable.sub_agent_espresso

/** The drinks of `design/sub-agent-icons`, one drawable each. */
private val cups = mapOf(
    "affogato" to R.drawable.sub_agent_affogato,
    "americano" to R.drawable.sub_agent_americano,
    "bombon" to R.drawable.sub_agent_bombon,
    "breve" to R.drawable.sub_agent_breve,
    "cafezinho" to R.drawable.sub_agent_cafezinho,
    "cappuccino" to R.drawable.sub_agent_cappuccino,
    "corretto" to R.drawable.sub_agent_corretto,
    "cortadito" to R.drawable.sub_agent_cortadito,
    "cortado" to R.drawable.sub_agent_cortado,
    "dalgona" to R.drawable.sub_agent_dalgona,
    "doppio" to R.drawable.sub_agent_doppio,
    "espressino" to R.drawable.sub_agent_espressino,
    "espresso" to R.drawable.sub_agent_espresso,
    "frappe" to R.drawable.sub_agent_frappe,
    "freddo" to R.drawable.sub_agent_freddo,
    "galao" to R.drawable.sub_agent_galao,
    "latte" to R.drawable.sub_agent_latte,
    "lungo" to R.drawable.sub_agent_lungo,
    "macchiato" to R.drawable.sub_agent_macchiato,
    "marocchino" to R.drawable.sub_agent_marocchino,
    "mazagran" to R.drawable.sub_agent_mazagran,
    "piccolo" to R.drawable.sub_agent_piccolo,
    "ristretto" to R.drawable.sub_agent_ristretto,
    "romano" to R.drawable.sub_agent_romano,
)

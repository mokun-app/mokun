// GENERATED from contracts/palette.json by scripts/design/generate-palette.mjs — do not edit; run `npm run palette:generate`.

package app.mokun.design.tokens

// Colours are 0xAARRGGBB longs; interaction layers carry their alpha.

/** Every palette role of one mode. */
public data class PaletteRoles(
    val windowBackground: Long,
    val sidebarBackground: Long,
    val sidebarShelf: Long,
    val panelBackground: Long,
    val rowSelectedFill: Long,
    val panelMuted: Long,
    val inlineCodeFill: Long,
    val chromeFill: Long,
    val chromeRaised: Long,
    val border: Long,
    val borderSoft: Long,
    val accent: Long,
    val accentSoft: Long,
    val accentFill: Long,
    val accentFillTop: Long,
    val accentFillBottom: Long,
    val onAccent: Long,
    val success: Long,
    val danger: Long,
    val dangerSoft: Long,
    val warning: Long,
    val warningSoft: Long,
    val ink: Long,
    val inkSecondary: Long,
    val inkMuted: Long,
    val railInk: Long,
    val shadowInk: Long,
    val scrim: Long,
    val printPaper: Long,
    val printEdge: Long,
)

public val LightPalette: PaletteRoles = PaletteRoles(
    windowBackground = 0xFFFBFAF8,
    sidebarBackground = 0xFFFAF9F5,
    sidebarShelf = 0xFFF3F2EE,
    panelBackground = 0xFFFEFEFE,
    rowSelectedFill = 0xFFDAD9D5,
    panelMuted = 0xFFF0EFED,
    inlineCodeFill = 0xFFECEBE9,
    chromeFill = 0xFFF0EFED,
    chromeRaised = 0xFFFEFEFE,
    border = 0xFFD8D7D3,
    borderSoft = 0xFFE8E7E4,
    accent = 0xFFA1500E,
    accentSoft = 0xFFEBC593,
    accentFill = 0xFFF7A066,
    accentFillTop = 0xFFFFB67F,
    accentFillBottom = 0xFFF58A45,
    onAccent = 0xFF3A1D08,
    success = 0xFF2A6840,
    danger = 0xFF9A4132,
    dangerSoft = 0xFFDEA68F,
    warning = 0xFF77570F,
    warningSoft = 0xFFE8D396,
    ink = 0xFF1F1D1C,
    inkSecondary = 0xFF3A3836,
    inkMuted = 0xFF54514E,
    railInk = 0xFF5A5652,
    shadowInk = 0xFF2F271D,
    scrim = 0x42000000,
    printPaper = 0xFFFFFFFF,
    printEdge = 0xFF1F1410,
)

public val DarkPalette: PaletteRoles = PaletteRoles(
    windowBackground = 0xFF232221,
    sidebarBackground = 0xFF222220,
    sidebarShelf = 0xFF1D1C1B,
    panelBackground = 0xFF2A2A27,
    rowSelectedFill = 0xFF32322F,
    panelMuted = 0xFF2D2D2C,
    inlineCodeFill = 0xFF323230,
    chromeFill = 0xFF2D2D2C,
    chromeRaised = 0xFF2A2A27,
    border = 0xFF434340,
    borderSoft = 0xFF333331,
    accent = 0xFFF2A268,
    accentSoft = 0xFFBB8558,
    accentFill = 0xFFF7A066,
    accentFillTop = 0xFFFFB67F,
    accentFillBottom = 0xFFF58A45,
    onAccent = 0xFF2B1404,
    success = 0xFF6BC285,
    danger = 0xFFDF7A65,
    dangerSoft = 0xFF6F382D,
    warning = 0xFFE3B855,
    warningSoft = 0xFF5E4819,
    ink = 0xFFEBE9E5,
    inkSecondary = 0xFFCECBC6,
    inkMuted = 0xFFACA8A2,
    railInk = 0xFFA19D97,
    shadowInk = 0xFF000000,
    scrim = 0x42000000,
    printPaper = 0xFF1F1410,
    printEdge = 0xFF3A2A20,
)

/** Increase Contrast: each aliased role takes the value of another role of the same mode. */
public val LightIncreasedContrastPalette: PaletteRoles = LightPalette.copy(
    inkSecondary = LightPalette.ink,
    inkMuted = LightPalette.inkSecondary,
    railInk = LightPalette.inkMuted,
    borderSoft = LightPalette.border,
    border = LightPalette.inkMuted,
)

public val DarkIncreasedContrastPalette: PaletteRoles = DarkPalette.copy(
    inkSecondary = DarkPalette.ink,
    inkMuted = DarkPalette.inkSecondary,
    railInk = DarkPalette.inkMuted,
    borderSoft = DarkPalette.border,
    border = DarkPalette.inkMuted,
)

/** Hover, focus, pressed, scrollbar and selection layers of one mode. */
public data class InteractionLayers(
    val hoverFill: Long,
    val scrollbarThumb: Long,
    val scrollbarThumbHover: Long,
    val focusRing: Long,
    val windowClose: Long,
    val windowClosePressed: Long,
    val fieldFocusStroke: Long,
    val selection: Long,
    val rowSelected: Long,
    val primaryDisabled: Long,
    val primaryLabelDisabled: Long,
    val primaryShadow: Long,
    val primaryShadowPressed: Long,
    val secondaryFill: Long,
    val secondaryPressed: Long,
    val iconFill: Long,
    val iconPressed: Long,
    val iconStrokePressed: Long,
    val dangerIconPressed: Long,
    val dangerLabelPressed: Long,
    val toolbarHover: Long,
    val toolbarActivePressed: Long,
)

public val LightInteraction: InteractionLayers = InteractionLayers(
    hoverFill = 0x0E1F1D1C,
    scrollbarThumb = 0x381F1D1C,
    scrollbarThumbHover = 0x611F1D1C,
    focusRing = 0xFFA1500E,
    windowClose = 0xFFC42B1C,
    windowClosePressed = 0xE6C42B1C,
    fieldFocusStroke = 0x57A1500E,
    selection = 0x42A1500E,
    rowSelected = 0x29A1500E,
    primaryDisabled = 0x66F7A066,
    primaryLabelDisabled = 0xBF3A1D08,
    primaryShadow = 0x1FA1500E,
    primaryShadowPressed = 0x0DA1500E,
    secondaryFill = 0xE6FEFEFE,
    secondaryPressed = 0x8CFEFEFE,
    iconFill = 0x94FEFEFE,
    iconPressed = 0xE6F0EFED,
    iconStrokePressed = 0xE0E8E7E4,
    dangerIconPressed = 0x8CDEA68F,
    dangerLabelPressed = 0xE69A4132,
    toolbarHover = 0xBFF0EFED,
    toolbarActivePressed = 0x33A1500E,
)

public val DarkInteraction: InteractionLayers = InteractionLayers(
    hoverFill = 0x12EBE9E5,
    scrollbarThumb = 0x33EBE9E5,
    scrollbarThumbHover = 0x57EBE9E5,
    focusRing = 0xFFF2A268,
    windowClose = 0xFFC42B1C,
    windowClosePressed = 0xE6C42B1C,
    fieldFocusStroke = 0x57F2A268,
    selection = 0x5CF2A268,
    rowSelected = 0x3DF2A268,
    primaryDisabled = 0x66F7A066,
    primaryLabelDisabled = 0xBF2B1404,
    primaryShadow = 0x1FF2A268,
    primaryShadowPressed = 0x0DF2A268,
    secondaryFill = 0xE62A2A27,
    secondaryPressed = 0x8C2A2A27,
    iconFill = 0x942A2A27,
    iconPressed = 0xE62D2D2C,
    iconStrokePressed = 0xE0333331,
    dangerIconPressed = 0x8C6F382D,
    dangerLabelPressed = 0xE6DF7A65,
    toolbarHover = 0xBF2D2D2C,
    toolbarActivePressed = 0x33F2A268,
)

/** Categorical icon-tile tints of one mode. */
public data class TintColors(
    val blue: Long,
    val teal: Long,
    val purple: Long,
    val pink: Long,
    val green: Long,
    val orange: Long,
    val red: Long,
    val indigo: Long,
    val gray: Long,
)

public val LightTints: TintColors = TintColors(
    blue = 0xFF4A7DB5,
    teal = 0xFF3B948F,
    purple = 0xFF8E68B0,
    pink = 0xFFC8677C,
    green = 0xFF4C9A5E,
    orange = 0xFFD06F37,
    red = 0xFFBF4F43,
    indigo = 0xFF6776BD,
    gray = 0xFF8D806E,
)

public val DarkTints: TintColors = TintColors(
    blue = 0xFF7CA8DA,
    teal = 0xFF67BDB4,
    purple = 0xFFB992CE,
    pink = 0xFFDF8FA0,
    green = 0xFF78C08A,
    orange = 0xFFEC9463,
    red = 0xFFE57F6D,
    indigo = 0xFF909FDC,
    gray = 0xFF9C8E80,
)

/** Code-syntax hues of one mode. */
public data class SyntaxColors(
    val number: Long,
    val comment: Long,
    val function: Long,
    val type: Long,
    val decorator: Long,
    val property: Long,
    val regexp: Long,
)

public val LightSyntax: SyntaxColors = SyntaxColors(
    number = 0xFF7052B8,
    comment = 0xFF857869,
    function = 0xFF247AA3,
    type = 0xFF944D1F,
    decorator = 0xFF7A42BD,
    property = 0xFF5B4A8A,
    regexp = 0xFFB0532C,
)

public val DarkSyntax: SyntaxColors = SyntaxColors(
    number = 0xFFBDA1F5,
    comment = 0xFF8F8073,
    function = 0xFF66C9ED,
    type = 0xFFDE9163,
    decorator = 0xFFC7A3F5,
    property = 0xFFC9B0E6,
    regexp = 0xFFF09070,
)

/** One drop-shadow layer; `blur` is the CSS blur in dp, the colour is always `shadowInk`. */
public data class ShadowLayer(val y: Float, val blur: Float, val lightAlpha: Float, val darkAlpha: Float)

/** Drop-shadow levels, smallest first: the large soft layer and an optional tight contact layer. */
public enum class ElevationLevel(public val ambient: ShadowLayer, public val contact: ShadowLayer?) {
    RAISED(ShadowLayer(y = 2.0f, blur = 6.0f, lightAlpha = 0.04f, darkAlpha = 0.2f), null),
    FLOAT(ShadowLayer(y = 6.0f, blur = 18.0f, lightAlpha = 0.09f, darkAlpha = 0.34f), ShadowLayer(y = 1.0f, blur = 2.0f, lightAlpha = 0.05f, darkAlpha = 0.28f)),
    OVERLAY(ShadowLayer(y = 8.0f, blur = 18.0f, lightAlpha = 0.14f, darkAlpha = 0.4f), null),
    POPOVER(ShadowLayer(y = 14.0f, blur = 36.0f, lightAlpha = 0.16f, darkAlpha = 0.46f), ShadowLayer(y = 1.0f, blur = 3.0f, lightAlpha = 0.08f, darkAlpha = 0.3f)),
    MODAL(ShadowLayer(y = 20.0f, blur = 48.0f, lightAlpha = 0.22f, darkAlpha = 0.4f), ShadowLayer(y = 2.0f, blur = 6.0f, lightAlpha = 0.08f, darkAlpha = 0.3f)),
    ;
}

/** The blur in dp behind every dialog, next to the scrim dim. */
public const val BackdropBlur: Float = 7.0f

/** The shared alpha scale. */
public object Opacity {
    public const val nearSolid: Float = 0.9f
    public const val strong: Float = 0.75f
    public const val dimmed: Float = 0.55f
    public const val faint: Float = 0.4f
    public const val tint: Float = 0.12f
    public const val tintStrong: Float = 0.2f
    public const val hoverFill: Float = 0.08f
    public const val subtleFill: Float = 0.05f
    public const val hitTarget: Float = 0.001f
}

package dev.moq1.whitelabel.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.shape.RoundedCornerShape
import dev.moq1.whitelabel.config.Style

/** colours of one design theme as `#rrggbb` text, from [Tokens]. */
data class ThemePalette(
    val bg: String,
    val surface: String,
    val surface2: String,
    val text: String,
    val textMuted: String,
    val border: String,
    val brand: String,
    val onBrand: String,
    val accent: String,
    val onAccent: String,
    val success: String,
    val warning: String,
    val danger: String,
    val dark: Boolean,
)

/** corner radii in dp, small to large. */
data class Radii(val sm: Int, val md: Int, val lg: Int)

/** the style choices as the design tokens and the brand colours turn them into. */
data class ResolvedTheme(
    val palette: ThemePalette,
    val radii: Radii,
    val background: String,
    /** which font family: `sans` (inter falls back to the system sans, no font file is bundled), `system` or `mono`. */
    val font: String,
)

object ThemeMath {
    /** `#rrggbb` as an opaque argb int. */
    fun parse(hex: String): Int = (0xFF000000L or hex.removePrefix("#").toLong(16)).toInt()

    private fun channel(hex: String, shift: Int): Int = (hexValue(hex) shr shift) and 0xFF

    private fun hexValue(hex: String): Int = hex.removePrefix("#").toInt(16)

    /** `#rrggbb` mixed with another by [ratio] (0 is [a], 1 is [b]). */
    fun blend(a: String, b: String, ratio: Double): String {
        fun mix(shift: Int) = Math.round(channel(a, shift) * (1 - ratio) + channel(b, shift) * ratio).toInt()
        return "#%02x%02x%02x".format(mix(16), mix(8), mix(0))
    }

    private fun luminance(hex: String): Double {
        fun lin(shift: Int): Double {
            val c = channel(hex, shift) / 255.0
            return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * lin(16) + 0.7152 * lin(8) + 0.0722 * lin(0)
    }

    /** black or white text, whichever has the higher contrast on [background]. */
    fun textOn(background: String): String {
        val l = luminance(background)
        return if ((l + 0.05) / 0.05 >= 1.05 / (l + 0.05)) "#000000" else "#ffffff"
    }

    /** `sharp` and `round` have their own radii; `rounded` keeps the theme's (same values as the web app). */
    fun radii(corners: String, theme: Radii): Radii = when (corners) {
        "sharp" -> Radii(2, 4, 6)
        "round" -> Radii(10, 18, 26)
        else -> theme
    }
}

object ThemeResolver {
    private fun palette(theme: String): ThemePalette = when (theme) {
        "night" -> ThemePalette(
            Tokens.NIGHT_COLOR_BG, Tokens.NIGHT_COLOR_SURFACE, Tokens.NIGHT_COLOR_SURFACE_2, Tokens.NIGHT_COLOR_TEXT,
            Tokens.NIGHT_COLOR_TEXT_MUTED, Tokens.NIGHT_COLOR_BORDER, Tokens.NIGHT_COLOR_BRAND, Tokens.NIGHT_COLOR_ON_BRAND,
            Tokens.NIGHT_COLOR_ACCENT, Tokens.NIGHT_COLOR_ON_ACCENT, Tokens.NIGHT_COLOR_SUCCESS, Tokens.NIGHT_COLOR_WARNING,
            Tokens.NIGHT_COLOR_DANGER, true,
        )
        "friendly" -> ThemePalette(
            Tokens.FRIENDLY_COLOR_BG, Tokens.FRIENDLY_COLOR_SURFACE, Tokens.FRIENDLY_COLOR_SURFACE_2, Tokens.FRIENDLY_COLOR_TEXT,
            Tokens.FRIENDLY_COLOR_TEXT_MUTED, Tokens.FRIENDLY_COLOR_BORDER, Tokens.FRIENDLY_COLOR_BRAND, Tokens.FRIENDLY_COLOR_ON_BRAND,
            Tokens.FRIENDLY_COLOR_ACCENT, Tokens.FRIENDLY_COLOR_ON_ACCENT, Tokens.FRIENDLY_COLOR_SUCCESS, Tokens.FRIENDLY_COLOR_WARNING,
            Tokens.FRIENDLY_COLOR_DANGER, false,
        )
        else -> ThemePalette(
            Tokens.CLEAR_COLOR_BG, Tokens.CLEAR_COLOR_SURFACE, Tokens.CLEAR_COLOR_SURFACE_2, Tokens.CLEAR_COLOR_TEXT,
            Tokens.CLEAR_COLOR_TEXT_MUTED, Tokens.CLEAR_COLOR_BORDER, Tokens.CLEAR_COLOR_BRAND, Tokens.CLEAR_COLOR_ON_BRAND,
            Tokens.CLEAR_COLOR_ACCENT, Tokens.CLEAR_COLOR_ON_ACCENT, Tokens.CLEAR_COLOR_SUCCESS, Tokens.CLEAR_COLOR_WARNING,
            Tokens.CLEAR_COLOR_DANGER, false,
        )
    }

    private fun themeRadii(theme: String): Radii = if (theme == "friendly") {
        Radii(Tokens.FRIENDLY_RADIUS_SM, Tokens.FRIENDLY_RADIUS_MD, Tokens.FRIENDLY_RADIUS_LG)
    } else {
        Radii(Tokens.CLEAR_RADIUS_SM, Tokens.CLEAR_RADIUS_MD, Tokens.CLEAR_RADIUS_LG)
    }

    /** the theme's palette with the brand and accent colours laid over it; text on a custom colour is picked for contrast. */
    fun resolve(style: Style): ResolvedTheme {
        var p = palette(style.theme)
        style.brand?.let { p = p.copy(brand = it, onBrand = ThemeMath.textOn(it)) }
        style.accent?.let { p = p.copy(accent = it, onAccent = ThemeMath.textOn(it)) }
        val background = when (style.background) {
            "tinted" -> ThemeMath.blend(p.bg, p.brand, 0.08)
            else -> p.bg
        }
        return ResolvedTheme(p, ThemeMath.radii(style.corners, themeRadii(style.theme)), background, style.font)
    }
}

/** extra values the screens use besides the material scheme. */
data class MoqColors(val brand: Color, val onBrand: Color, val accent: Color, val success: Color, val warning: Color, val muted: Color, val surface2: Color, val border: Color)

val LocalMoqColors = staticCompositionLocalOf {
    MoqColors(Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified)
}

val LocalPageBrush = staticCompositionLocalOf<Brush?> { null }

object MoqTheme {
    val colors: MoqColors
        @Composable @ReadOnlyComposable get() = LocalMoqColors.current
}

private fun c(hex: String) = Color(ThemeMath.parse(hex))

private fun fontFamily(font: String): FontFamily = when (font) {
    "mono" -> FontFamily.Monospace
    else -> FontFamily.SansSerif // `inter` and `system`: no font file is bundled, the system sans is used
}

@Composable
fun AppTheme(style: Style, content: @Composable () -> Unit) {
    val t = ThemeResolver.resolve(style)
    val p = t.palette
    val scheme: ColorScheme = (if (p.dark) darkColorScheme() else lightColorScheme()).copy(
        primary = c(p.brand),
        onPrimary = c(p.onBrand),
        secondary = c(p.accent),
        onSecondary = c(p.onAccent),
        background = c(t.background),
        onBackground = c(p.text),
        surface = c(p.surface),
        onSurface = c(p.text),
        surfaceVariant = c(p.surface2),
        onSurfaceVariant = c(p.textMuted),
        outline = c(p.border),
        error = c(p.danger),
    )
    val family = fontFamily(t.font)
    val base = Typography()
    val typography = Typography(
        displayLarge = base.displayLarge.copy(fontFamily = family),
        headlineMedium = base.headlineMedium.copy(fontFamily = family),
        titleLarge = base.titleLarge.copy(fontFamily = family),
        titleMedium = base.titleMedium.copy(fontFamily = family),
        bodyLarge = base.bodyLarge.copy(fontFamily = family),
        bodyMedium = base.bodyMedium.copy(fontFamily = family),
        bodySmall = base.bodySmall.copy(fontFamily = family),
        labelLarge = base.labelLarge.copy(fontFamily = family),
    )
    val shapes = Shapes(
        small = RoundedCornerShape(t.radii.sm.dp),
        medium = RoundedCornerShape(t.radii.md.dp),
        large = RoundedCornerShape(t.radii.lg.dp),
    )
    val brush = if (style.background == "gradient") {
        Brush.verticalGradient(listOf(c(ThemeMath.blend(p.bg, p.brand, 0.14)), c(p.bg)))
    } else {
        null
    }
    val moq = MoqColors(c(p.brand), c(p.onBrand), c(p.accent), c(p.success), c(p.warning), c(p.textMuted), c(p.surface2), c(p.border))
    CompositionLocalProvider(LocalMoqColors provides moq, LocalPageBrush provides brush) {
        MaterialTheme(colorScheme = scheme, typography = typography, shapes = shapes, content = content)
    }
}

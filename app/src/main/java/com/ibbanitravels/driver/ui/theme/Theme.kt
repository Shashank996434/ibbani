package com.ibbanitravels.driver.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val IbbaniColors = lightColorScheme(
    primary = Forest,
    onPrimary = Color.White,
    primaryContainer = Moss,
    onPrimaryContainer = Color.White,
    secondary = Amber,
    onSecondary = Forest,
    background = Cream,
    onBackground = Forest,
    surface = Paper,
    onSurface = Forest,
    surfaceVariant = Cream,
    onSurfaceVariant = Muted,
    error = Danger,
    onError = Color.White,
)

@Composable
fun IbbaniTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = IbbaniColors, typography = Typography, content = content)
}

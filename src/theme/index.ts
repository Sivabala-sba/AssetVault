import { MD3LightTheme, MD3DarkTheme, configureFonts } from 'react-native-paper';
import { Palette, FontFamily } from './tokens';

const baseFontConfig = {
  fontFamily: FontFamily.regular,
};

const appFonts = configureFonts({
  config: {
    ...baseFontConfig,
    displayLarge: { ...MD3LightTheme.fonts.displayLarge, fontFamily: FontFamily.extraBold },
    displayMedium: { ...MD3LightTheme.fonts.displayMedium, fontFamily: FontFamily.extraBold },
    headlineLarge: { ...MD3LightTheme.fonts.headlineLarge, fontFamily: FontFamily.bold },
    headlineMedium: { ...MD3LightTheme.fonts.headlineMedium, fontFamily: FontFamily.bold },
    headlineSmall: { ...MD3LightTheme.fonts.headlineSmall, fontFamily: FontFamily.bold },
    titleLarge: { ...MD3LightTheme.fonts.titleLarge, fontFamily: FontFamily.semiBold },
    titleMedium: { ...MD3LightTheme.fonts.titleMedium, fontFamily: FontFamily.bold },
    titleSmall: { ...MD3LightTheme.fonts.titleSmall, fontFamily: FontFamily.semiBold },
    bodyLarge: { ...MD3LightTheme.fonts.bodyLarge, fontFamily: FontFamily.regular },
    bodyMedium: { ...MD3LightTheme.fonts.bodyMedium, fontFamily: FontFamily.medium },
    bodySmall: { ...MD3LightTheme.fonts.bodySmall, fontFamily: FontFamily.medium },
    labelLarge: { ...MD3LightTheme.fonts.labelLarge, fontFamily: FontFamily.semiBold },
    labelMedium: { ...MD3LightTheme.fonts.labelMedium, fontFamily: FontFamily.semiBold },
    labelSmall: { ...MD3LightTheme.fonts.labelSmall, fontFamily: FontFamily.bold },
  },
});

// ─── Light Theme ──────────────────────────────────────────────────────────────
export const LightTheme = {
  ...MD3LightTheme,
  fonts: appFonts,
  roundness: 16,
  colors: {
    ...MD3LightTheme.colors,
    primary:          Palette.primaryBlue,
    primaryContainer: Palette.primaryBlueLight,
    secondary:        Palette.primaryBlueDark,
    background:       Palette.background,
    surface:          Palette.surface,
    surfaceVariant:   Palette.surfaceVariant,
    outline:          Palette.border,
    onSurface:        Palette.textPrimary,
    onSurfaceVariant: Palette.textSecondary,
    onBackground:     Palette.textPrimary,
    onPrimary:        Palette.white,
    error:            Palette.statusDanger,
    onError:          Palette.white,
  },
  custom: {
    statusActive:      Palette.statusActive,
    statusActiveBg:    Palette.statusActiveBg,
    statusWarning:     Palette.statusWarning,
    statusWarningBg:   Palette.statusWarningBg,
    statusDanger:      Palette.statusDanger,
    statusDangerBg:    Palette.statusDangerBg,
    textSecondary:     Palette.textSecondary,
    textDisabled:      Palette.textDisabled,
    border:            Palette.border,
    surfaceVariant:    Palette.surfaceVariant,
  },
};

// ─── Dark Theme ───────────────────────────────────────────────────────────────
export const DarkTheme = {
  ...MD3DarkTheme,
  fonts: appFonts,
  roundness: 16,
  colors: {
    ...MD3DarkTheme.colors,
    primary:          '#60A5FA',
    primaryContainer: '#1E3A8A',
    secondary:        '#93C5FD',
    background:       Palette.backgroundDark,
    surface:          Palette.surfaceDark,
    surfaceVariant:   Palette.surfaceVariantDark,
    outline:          Palette.borderDark,
    onSurface:        Palette.textPrimaryDark,
    onSurfaceVariant: Palette.textSecondaryDark,
    onBackground:     Palette.textPrimaryDark,
    onPrimary:        Palette.white,
    error:            Palette.statusDangerDark,
    onError:          Palette.white,
  },
  custom: {
    statusActive:      Palette.statusActiveDark,
    statusActiveBg:    Palette.statusActiveBgDark,
    statusWarning:     Palette.statusWarningDark,
    statusWarningBg:   Palette.statusWarningBgDark,
    statusDanger:      Palette.statusDangerDark,
    statusDangerBg:    Palette.statusDangerBgDark,
    textSecondary:     Palette.textSecondaryDark,
    textDisabled:      Palette.textDisabledDark,
    border:            Palette.borderDark,
    surfaceVariant:    Palette.surfaceVariantDark,
  },
};

// AppTheme is a loose structural type so both LightTheme and DarkTheme satisfy it.
export type AppTheme = {
  colors: {
    primary: string;
    primaryContainer: string;
    secondary: string;
    background: string;
    surface: string;
    surfaceVariant: string;
    outline: string;
    onSurface: string;
    onSurfaceVariant: string;
    onBackground: string;
    onPrimary: string;
    error: string;
    onError: string;
    [key: string]: string | unknown;
  };
  custom: {
    statusActive: string;
    statusActiveBg: string;
    statusWarning: string;
    statusWarningBg: string;
    statusDanger: string;
    statusDangerBg: string;
    textSecondary: string;
    textDisabled: string;
    border: string;
    surfaceVariant: string;
  };
  dark: boolean;
  roundness: number;
  animation: { scale: number };
  fonts: typeof MD3LightTheme['fonts'];
};


// ─── Colour Tokens (Stitch Redesigned) ───────────────────────────────────────
//
// Primary:  Royal Blue (#1D4ED8) with Hero Gradient (#1E40AF → #1D4ED8 → #0284C7)
// Surfaces: Cool Ice Slate (#F4F7FB) ground with crisp White (#FFFFFF) cards
// Status colours:
//   Active       → green  (#15803D / #DCFCE7)
//   ExpiringSoon → amber  (#B45309 / #FEF3C7)
//   Expired      → red    (#B91C1C / #FEE2E2)

export const FontFamily = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semiBold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extraBold: 'PlusJakartaSans_800ExtraBold',
} as const;

export const Palette = {
  // Brand
  primaryBlue: '#1D4ED8',
  primaryBlueDark: '#1E40AF',
  primaryBlueLight: '#EBF3FF',
  heroGradient: ['#1E40AF', '#1D4ED8', '#0284C7'] as const,
  urgentCoralGradient: ['#FFB3A7', '#FF8A78'] as const,
  urgentAmberGradient: ['#FFD685', '#F5A623'] as const,

  // Status – active/healthy (green)
  statusActive: '#15803D',
  statusActiveBg: '#DCFCE7',
  statusActiveDark: '#4ADE80',
  statusActiveBgDark: '#143322',

  // Status – expiring soon (amber)
  statusWarning: '#B45309',
  statusWarningBg: '#FEF3C7',
  statusWarningDark: '#FBBF24',
  statusWarningBgDark: '#3B2806',

  // Status – expired / overdue (red)
  statusDanger: '#B91C1C',
  statusDangerBg: '#FEE2E2',
  statusDangerDark: '#F87171',
  statusDangerBgDark: '#3D1515',

  // Neutrals – Light mode (Stitch Cool Ice Slate)
  white: '#FFFFFF',
  background: '#F4F7FB',
  surface: '#FFFFFF',
  surfaceVariant: '#EEF2F6',
  border: '#E2E8F0',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#334155',
  textDisabled: '#94A3B8',
  textInverse: '#FFFFFF',
  dotAlert: '#EF4444',
  indicatorAmber: '#F59E0B',

  // Neutrals – Dark mode (Adapted Slate Vault)
  backgroundDark: '#0F1117',
  surfaceDark: '#181B24',
  surfaceVariantDark: '#222736',
  borderDark: '#2E3446',
  textPrimaryDark: '#F1F5F9',
  textSecondaryDark: '#94A3B8',
  textDisabledDark: '#64748B',

  // Misc
  overlay: 'rgba(15, 23, 42, 0.5)',
  transparent: 'transparent',
} as const;

// ─── Typography Scale ─────────────────────────────────────────────────────────

export const Typography = {
  // Display
  displayLarge:  { fontFamily: FontFamily.extraBold, fontSize: 32, fontWeight: '800' as const, lineHeight: 38, letterSpacing: -0.6 },
  displayMedium: { fontFamily: FontFamily.extraBold, fontSize: 26, fontWeight: '800' as const, lineHeight: 32, letterSpacing: -0.5 },

  // Headline
  headlineLarge:  { fontFamily: FontFamily.bold, fontSize: 22, fontWeight: '700' as const, lineHeight: 28 },
  headlineMedium: { fontFamily: FontFamily.bold, fontSize: 20, fontWeight: '700' as const, lineHeight: 24, letterSpacing: -0.2 },
  headlineSmall:  { fontFamily: FontFamily.bold, fontSize: 17, fontWeight: '700' as const, lineHeight: 22 },

  // Title
  titleLarge:   { fontFamily: FontFamily.semiBold, fontSize: 16, fontWeight: '600' as const, lineHeight: 22 },
  titleMedium:  { fontFamily: FontFamily.bold, fontSize: 15, fontWeight: '700' as const, lineHeight: 20 },
  titleSmall:   { fontFamily: FontFamily.semiBold, fontSize: 13, fontWeight: '600' as const, lineHeight: 18 },

  // Body
  bodyLarge:   { fontFamily: FontFamily.regular, fontSize: 15, fontWeight: '400' as const, lineHeight: 22 },
  bodyMedium:  { fontFamily: FontFamily.medium, fontSize: 13, fontWeight: '500' as const, lineHeight: 18 },
  bodySmall:   { fontFamily: FontFamily.medium, fontSize: 12, fontWeight: '500' as const, lineHeight: 16 },

  // Label
  labelLarge:  { fontFamily: FontFamily.semiBold, fontSize: 14, fontWeight: '600' as const },
  labelMedium: { fontFamily: FontFamily.semiBold, fontSize: 12, fontWeight: '600' as const },
  labelSmall:  { fontFamily: FontFamily.bold, fontSize: 10, fontWeight: '700' as const, letterSpacing: 0.5 },
} as const;

// ─── Spacing Scale ────────────────────────────────────────────────────────────

export const Spacing = {
  xs:  4,
  sm:  8,
  md:  12,
  lg:  16,
  xl:  20,
  xxl: 24,
  xxxl: 32,
} as const;

// ─── Border radius ────────────────────────────────────────────────────────────

export const Radius = {
  sm:   6,
  md:   10,
  lg:   16,
  xl:   24,
  full: 9999,
} as const;

// ─── Elevation / Shadow ───────────────────────────────────────────────────────

export const Elevation = {
  none: 0,
  low:  2,
  mid:  4,
  high: 8,
} as const;

import React, { useEffect, useState, useRef } from 'react';
import { View, StyleSheet, AppState, AppStateStatus } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PaperProvider } from 'react-native-paper';
import { Stack, SplashScreen, useRouter } from 'expo-router';
import { useColorScheme } from 'react-native';
import { LightTheme, DarkTheme } from '../src/theme';
import { useSettingsStore } from '../src/store/settingsStore';
import { initDatabase } from '../src/db/migrations';
import { initNotifications, addNotificationResponseListener } from '../src/services/notifications';
import {
  getLockConfig,
  isPinSet,
  AppLockConfig,
  DEFAULT_LOCK_CONFIG,
} from '../src/services/security';
import { AppLockScreen } from '../src/components/security/AppLockScreen';
import { OnboardingModal } from '../src/components/onboarding/OnboardingModal';
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import '../src/i18n';

// Keep splash screen up while we initialise
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const router = useRouter();
  const systemColorScheme = useColorScheme();
  const themePreference = useSettingsStore((s) => s.themePreference);
  const hasCompletedOnboarding = useSettingsStore((s) => s.hasCompletedOnboarding);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const setHasCompletedOnboarding = useSettingsStore((s) => s.setHasCompletedOnboarding);
  const hydrateSettings = useSettingsStore((s) => s.hydrateSettings);
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [lockConfig, setLockConfig] = useState<AppLockConfig>(DEFAULT_LOCK_CONFIG);
  const [isLocked, setIsLocked] = useState(false);
  const [privacyShield, setPrivacyShield] = useState(false);
  const backgroundedAtRef = useRef<number | null>(null);

  const theme =
    themePreference === 'light'
      ? LightTheme
      : themePreference === 'dark'
      ? DarkTheme
      : systemColorScheme === 'dark'
      ? DarkTheme
      : LightTheme;

  useEffect(() => {
    Promise.all([
      initDatabase(),
      initNotifications(),
      hydrateSettings(),
      getLockConfig(),
      isPinSet(),
    ])
      .then(([, , , cfg, pinExists]) => {
        setLockConfig(cfg);
        if (cfg.enabled && pinExists) {
          setIsLocked(true);
        }
        setDbReady(true);
        SplashScreen.hideAsync();
      })
      .catch((e) => {
        console.error('App init failed:', e);
        setDbError('App initialisation failed. Please restart the app.');
        SplashScreen.hideAsync();
      });

    // Handle tapping a notification to open the asset
    const removeNotificationListener = addNotificationResponseListener((assetId) => {
      router.push(`/asset/${assetId}` as any);
    });

    // AppState listener for recent-apps privacy shield & background lock timeout
    const appStateSub = AppState.addEventListener('change', async (nextState: AppStateStatus) => {
      const [cfg, pinExists] = await Promise.all([getLockConfig(), isPinSet()]);
      setLockConfig(cfg);

      if (!cfg.enabled || !pinExists) {
        setPrivacyShield(false);
        return;
      }

      if (nextState === 'inactive' || nextState === 'background') {
        setPrivacyShield(true);
        if (!backgroundedAtRef.current) {
          backgroundedAtRef.current = Date.now();
        }
      } else if (nextState === 'active') {
        setPrivacyShield(false);
        if (backgroundedAtRef.current) {
          const elapsedSec = (Date.now() - backgroundedAtRef.current) / 1000;
          if (elapsedSec >= cfg.timeoutSeconds) {
            setIsLocked(true);
          }
          backgroundedAtRef.current = null;
        }
      }
    });

    return () => {
      removeNotificationListener();
      appStateSub.remove();
    };
  }, []);

  if (!dbReady && !dbError) {
    return (
      <View style={[styles.loading, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  if (dbError) {
    return (
      <View style={[styles.loading, { backgroundColor: theme.colors.background }]}>
        <Text style={{ color: theme.colors.error, textAlign: 'center', margin: 24 }}>
          {dbError}
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <PaperProvider theme={theme}>
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
        <OnboardingModal
          visible={hydrated && !hasCompletedOnboarding && !isLocked}
          onComplete={() => setHasCompletedOnboarding(true)}
        />
        {isLocked && (
          <AppLockScreen
            mode="unlock"
            biometricEnabled={lockConfig.biometricEnabled}
            onUnlocked={() => setIsLocked(false)}
            onResetComplete={() => {
              setIsLocked(false);
              setLockConfig(DEFAULT_LOCK_CONFIG);
              router.replace('/(tabs)' as any);
            }}
          />
        )}
        {!isLocked && privacyShield && <AppLockScreen mode="privacyShield" />}
      </PaperProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

import React from 'react';
import { Tabs, useRouter } from 'expo-router';
import { View, TouchableOpacity, StyleSheet, useColorScheme, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettingsStore } from '../../src/store/settingsStore';
import { LightTheme, DarkTheme } from '../../src/theme';
import { FontFamily, Palette, Radius } from '../../src/theme/tokens';
import { useTranslation } from 'react-i18next';

const TAB_ICONS: Record<string, { active: string; inactive: string }> = {
  index: { active: 'home', inactive: 'home-outline' },
  assets: { active: 'package-variant', inactive: 'package-variant-closed' },
  reminders: { active: 'bell', inactive: 'bell-outline' },
  settings: { active: 'cog', inactive: 'cog-outline' },
};

export default function TabsLayout() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const systemColorScheme = useColorScheme();
  const themePreference = useSettingsStore((s) => s.themePreference);

  const theme =
    themePreference === 'light'
      ? LightTheme
      : themePreference === 'dark'
      ? DarkTheme
      : systemColorScheme === 'dark'
      ? DarkTheme
      : LightTheme;

  const activeTint = theme.colors.primary;
  const inactiveTint = theme.custom.textSecondary;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
      }}
      tabBar={({ state, descriptors }) => (
        <View
          style={[
            styles.outerWrap,
            {
              paddingBottom: Math.max(insets.bottom, 12),
              backgroundColor: 'transparent',
            },
          ]}
          pointerEvents="box-none"
        >
          <View
            style={[
              styles.pillBar,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.custom.border,
                shadowColor: '#0F172A',
                shadowOpacity: theme.dark ? 0.35 : 0.1,
              },
            ]}
          >
            {state.routes.map((route, index) => {
              const { options } = descriptors[route.key];
              const label =
                typeof options.tabBarLabel === 'string'
                  ? options.tabBarLabel
                  : options.title !== undefined
                  ? options.title
                  : route.name;

              const isFocused = state.index === index;
              const icons = TAB_ICONS[route.name] || {
                active: 'circle',
                inactive: 'circle-outline',
              };

              const onPress = () => {
                if (!isFocused) {
                  const target =
                    route.name === 'index' ? '/(tabs)' : `/(tabs)/${route.name}`;
                  router.navigate(target as any);
                }
              };

              return (
                <TouchableOpacity
                  key={route.key}
                  accessibilityRole="button"
                  accessibilityState={isFocused ? { selected: true } : {}}
                  accessibilityLabel={options.tabBarAccessibilityLabel || label}
                  onPress={onPress}
                  activeOpacity={0.75}
                  style={styles.tabItem}
                >
                  <View
                    style={[
                      styles.iconPill,
                      isFocused && { backgroundColor: theme.colors.primaryContainer },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={(isFocused ? icons.active : icons.inactive) as any}
                      size={21}
                      color={isFocused ? activeTint : inactiveTint}
                    />
                  </View>
                  <Text
                    style={[
                      styles.tabLabel,
                      {
                        color: isFocused ? activeTint : inactiveTint,
                        fontFamily: isFocused ? FontFamily.bold : FontFamily.medium,
                        fontWeight: isFocused ? '700' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                  {isFocused && <View style={styles.activeIndicator} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.home') }} />
      <Tabs.Screen name="assets" options={{ title: t('tabs.assets') }} />
      <Tabs.Screen name="reminders" options={{ title: t('tabs.reminders') }} />
      <Tabs.Screen name="settings" options={{ title: t('tabs.settings') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  pillBar: {
    flexDirection: 'row',
    height: 66,
    borderRadius: Radius.xl,
    borderWidth: 1,
    paddingHorizontal: 8,
    alignItems: 'center',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: Platform.OS === 'android' ? 8 : 0,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    height: '100%',
  },
  iconPill: {
    width: 40,
    height: 30,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  activeIndicator: {
    width: 24,
    height: 3.5,
    borderRadius: Radius.full,
    backgroundColor: Palette.indicatorAmber,
    marginTop: 1,
  },
});

import { create } from 'zustand';
import i18n from '../i18n';
import { getAppPreference, setAppPreference } from '../services/security';

export type ThemePreference = 'system' | 'light' | 'dark';
export type LanguageCode = 'en' | 'ta';

interface SettingsState {
  themePreference: ThemePreference;
  language: LanguageCode;
  hasCompletedOnboarding: boolean;
  defaultNotificationTime: string;
  defaultAlertOffsets: number[];
  hydrated: boolean;
  setTheme: (theme: ThemePreference) => void;
  setLanguage: (lang: LanguageCode) => void;
  setHasCompletedOnboarding: (completed: boolean) => void;
  setDefaultNotificationTime: (time: string) => void;
  setDefaultAlertOffsets: (offsets: number[]) => void;
  hydrateSettings: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  themePreference: 'system',
  language: 'en',
  hasCompletedOnboarding: false,
  defaultNotificationTime: '09:00',
  defaultAlertOffsets: [60, 30, 14, 3],
  hydrated: false,

  setTheme: (themePreference) => {
    set({ themePreference });
    setAppPreference('themePreference', themePreference).catch(() => {});
  },

  setLanguage: (language) => {
    i18n.changeLanguage(language).catch(() => {});
    set({ language });
    setAppPreference('language', language).catch(() => {});
  },

  setHasCompletedOnboarding: (hasCompletedOnboarding) => {
    set({ hasCompletedOnboarding });
    setAppPreference('hasCompletedOnboarding', hasCompletedOnboarding ? 'true' : 'false').catch(
      () => {}
    );
  },

  setDefaultNotificationTime: (defaultNotificationTime) => {
    set({ defaultNotificationTime });
    setAppPreference('defaultNotificationTime', defaultNotificationTime).catch(() => {});
  },

  setDefaultAlertOffsets: (defaultAlertOffsets) => {
    set({ defaultAlertOffsets });
    setAppPreference('defaultAlertOffsets', JSON.stringify(defaultAlertOffsets)).catch(() => {});
  },

  hydrateSettings: async () => {
    try {
      const [themeRaw, langRaw, onbRaw, timeRaw, offsetsRaw] = await Promise.all([
        getAppPreference('themePreference'),
        getAppPreference('language'),
        getAppPreference('hasCompletedOnboarding'),
        getAppPreference('defaultNotificationTime'),
        getAppPreference('defaultAlertOffsets'),
      ]);

      const themePreference: ThemePreference =
        themeRaw === 'light' || themeRaw === 'dark' || themeRaw === 'system'
          ? themeRaw
          : 'system';
      const language: LanguageCode = langRaw === 'ta' ? 'ta' : 'en';
      if (language !== i18n.language) {
        await i18n.changeLanguage(language).catch(() => {});
      }

      const hasCompletedOnboarding = onbRaw === 'true';
      const defaultNotificationTime = timeRaw || '09:00';
      let defaultAlertOffsets = [60, 30, 14, 3];
      if (offsetsRaw) {
        try {
          const parsed = JSON.parse(offsetsRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            defaultAlertOffsets = parsed;
          }
        } catch {}
      }

      set({
        themePreference,
        language,
        hasCompletedOnboarding,
        defaultNotificationTime,
        defaultAlertOffsets,
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },
}));

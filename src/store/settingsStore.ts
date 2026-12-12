import { create } from 'zustand';
import i18n from '../i18n';
import { getAppPreference, setAppPreference } from '../services/security';
import { settingsRepository, SETTINGS_KEYS } from '../db/settings';
import { sanitizeDisplayName } from '../logic/profile';

export type ThemePreference = 'system' | 'light' | 'dark';
export type LanguageCode = 'en' | 'ta';

interface SettingsState {
  themePreference: ThemePreference;
  language: LanguageCode;
  hasCompletedOnboarding: boolean;
  defaultNotificationTime: string;
  defaultAlertOffsets: number[];
  displayName: string | null;
  namePromptDismissed: boolean;
  hydrated: boolean;
  setTheme: (theme: ThemePreference) => void;
  setLanguage: (lang: LanguageCode) => void;
  setHasCompletedOnboarding: (completed: boolean) => void;
  setDefaultNotificationTime: (time: string) => void;
  setDefaultAlertOffsets: (offsets: number[]) => void;
  setDisplayName: (name: string | null) => Promise<void>;
  dismissNamePrompt: () => Promise<void>;
  clearProfileSettings: () => Promise<void>;
  hydrateSettings: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  themePreference: 'system',
  language: 'en',
  hasCompletedOnboarding: false,
  defaultNotificationTime: '09:00',
  defaultAlertOffsets: [60, 30, 14, 3],
  displayName: null,
  namePromptDismissed: false,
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

  setDisplayName: async (rawName) => {
    const clean = sanitizeDisplayName(rawName);
    set({ displayName: clean, namePromptDismissed: true });
    try {
      if (clean) {
        await settingsRepository.set(SETTINGS_KEYS.DISPLAY_NAME, clean);
      } else {
        await settingsRepository.remove(SETTINGS_KEYS.DISPLAY_NAME);
      }
      await settingsRepository.set(SETTINGS_KEYS.NAME_PROMPT_DISMISSED, 'true');
    } catch {}
  },

  dismissNamePrompt: async () => {
    set({ namePromptDismissed: true });
    try {
      await settingsRepository.set(SETTINGS_KEYS.NAME_PROMPT_DISMISSED, 'true');
    } catch {}
  },

  clearProfileSettings: async () => {
    set({ displayName: null, namePromptDismissed: false });
    try {
      await settingsRepository.clearAll();
    } catch {}
  },

  hydrateSettings: async () => {
    try {
      const [themeRaw, langRaw, onbRaw, timeRaw, offsetsRaw, displayNameRaw, dismissedRaw] =
        await Promise.all([
          getAppPreference('themePreference'),
          getAppPreference('language'),
          getAppPreference('hasCompletedOnboarding'),
          getAppPreference('defaultNotificationTime'),
          getAppPreference('defaultAlertOffsets'),
          settingsRepository.get(SETTINGS_KEYS.DISPLAY_NAME).catch(() => null),
          settingsRepository.get(SETTINGS_KEYS.NAME_PROMPT_DISMISSED).catch(() => null),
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

      const displayName = sanitizeDisplayName(displayNameRaw);
      const namePromptDismissed = dismissedRaw === 'true' || Boolean(displayName);

      set({
        themePreference,
        language,
        hasCompletedOnboarding,
        defaultNotificationTime,
        defaultAlertOffsets,
        displayName,
        namePromptDismissed,
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },
}));

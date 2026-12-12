import React, { useState } from 'react';
import { View, StyleSheet, Modal, TouchableOpacity } from 'react-native';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../hooks/useAppTheme';
import { AppButton } from '../common/AppButton';
import { AppTextField } from '../common/AppTextField';
import { useSettingsStore } from '../../store/settingsStore';
import { MAX_DISPLAY_NAME_LENGTH } from '../../logic/profile';
import { Radius, Spacing, Typography } from '../../theme/tokens';

interface OnboardingModalProps {
  visible: boolean;
  onComplete: () => void;
}

const STEPS = [
  {
    icon: 'camera-document',
    titleKey: 'onboarding.step1Title',
    descKey: 'onboarding.step1Desc',
    isNameStep: false,
  },
  {
    icon: 'text-box-check-outline',
    titleKey: 'onboarding.step2Title',
    descKey: 'onboarding.step2Desc',
    isNameStep: false,
  },
  {
    icon: 'bell-ring-outline',
    titleKey: 'onboarding.step3Title',
    descKey: 'onboarding.step3Desc',
    isNameStep: false,
  },
  {
    icon: 'account-circle-outline',
    titleKey: 'profile.askNameTitle',
    descKey: 'profile.askNameSubtitle',
    isNameStep: true,
  },
];

export function OnboardingModal({ visible, onComplete }: OnboardingModalProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const setDisplayName = useSettingsStore((s) => s.setDisplayName);
  const dismissNamePrompt = useSettingsStore((s) => s.dismissNamePrompt);
  const [stepIndex, setStepIndex] = useState(0);
  const [nameInput, setNameInput] = useState('');

  if (!visible) return null;

  const current = STEPS[stepIndex];
  const isLast = stepIndex === STEPS.length - 1;

  const handleNext = async () => {
    if (isLast) {
      await setDisplayName(nameInput);
      setStepIndex(0);
      setNameInput('');
      onComplete();
    } else {
      setStepIndex((prev) => prev + 1);
    }
  };

  const handleSkip = async () => {
    await dismissNamePrompt();
    setStepIndex(0);
    setNameInput('');
    onComplete();
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={handleSkip}>
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.colors.background }]}
        edges={['top', 'bottom']}
      >
        {/* Top Row: Step counter & Skip */}
        <View style={styles.topRow}>
          <Text style={[styles.stepLabel, { color: theme.custom.textSecondary }]}>
            {t('onboarding.stepOf', { current: stepIndex + 1, total: STEPS.length })}
          </Text>
          <TouchableOpacity
            onPress={handleSkip}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.skip')}
            style={styles.skipBtn}
          >
            <Text style={[styles.skipText, { color: theme.colors.primary }]}>
              {t('onboarding.skip')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Center Illustration & Copy */}
        <View style={styles.centerContent}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: theme.colors.primaryContainer },
            ]}
          >
            <MaterialCommunityIcons
              name={current.icon as any}
              size={64}
              color={theme.colors.primary}
            />
          </View>

          <Text
            style={[styles.title, { color: theme.colors.onSurface }]}
            maxFontSizeMultiplier={1.4}
          >
            {t(current.titleKey)}
          </Text>

          <Text
            style={[styles.desc, { color: theme.custom.textSecondary }]}
            maxFontSizeMultiplier={1.4}
          >
            {t(current.descKey)}
          </Text>

          {current.isNameStep ? (
            <View style={{ width: '100%', marginTop: Spacing.sm }}>
              <AppTextField
                label={t('profile.displayNameLabel')}
                placeholder={t('profile.displayNamePlaceholder')}
                value={nameInput}
                onChangeText={setNameInput}
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                autoCapitalize="words"
              />
              <Text
                style={{
                  fontSize: 12,
                  textAlign: 'right',
                  marginTop: 4,
                  color:
                    MAX_DISPLAY_NAME_LENGTH - nameInput.length <= 5
                      ? theme.colors.error
                      : theme.custom.textSecondary,
                }}
              >
                {t('profile.charsRemaining', {
                  count: Math.max(0, MAX_DISPLAY_NAME_LENGTH - nameInput.length),
                })}
              </Text>
            </View>
          ) : (
            <View
              style={[
                styles.noteBox,
                { backgroundColor: theme.custom.surfaceVariant },
              ]}
            >
              <MaterialCommunityIcons
                name="shield-check-outline"
                size={18}
                color={theme.colors.primary}
              />
              <Text
                style={[styles.noteText, { color: theme.custom.textSecondary }]}
                maxFontSizeMultiplier={1.3}
              >
                {t('onboarding.permissionNote')}
              </Text>
            </View>
          )}
        </View>

        {/* Bottom Dots & Action */}
        <View style={styles.footer}>
          <View style={styles.dotsRow}>
            {STEPS.map((_, idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  {
                    backgroundColor:
                      idx === stepIndex ? theme.colors.primary : theme.custom.border,
                    width: idx === stepIndex ? 24 : 8,
                  },
                ]}
              />
            ))}
          </View>

          <AppButton
            label={isLast ? t('onboarding.getStarted') : t('onboarding.next')}
            variant="primary"
            onPress={handleNext}
            fullWidth
            icon={isLast ? 'check' : 'arrow-right'}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepLabel: {
    ...Typography.labelMedium,
    fontWeight: '600',
  },
  skipBtn: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  skipText: {
    ...Typography.labelLarge,
    fontWeight: '700',
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
  },
  iconCircle: {
    width: 128,
    height: 128,
    borderRadius: 64,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.xl,
  },
  title: {
    ...Typography.headlineSmall,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  desc: {
    ...Typography.bodyLarge,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: Spacing.xl,
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.md,
    gap: Spacing.sm,
    maxWidth: 340,
  },
  noteText: {
    ...Typography.bodySmall,
    flex: 1,
  },
  footer: {
    gap: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
});

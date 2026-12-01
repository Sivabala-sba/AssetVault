import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../hooks/useAppTheme';
import {
  verifyPin,
  setPin,
  authenticateWithBiometrics,
  isBiometricAvailable,
} from '../../services/security';
import { deleteAllUserData } from '../../services/dataExport';
import { Radius, Spacing, Typography } from '../../theme/tokens';

interface AppLockScreenProps {
  mode: 'unlock' | 'setup' | 'privacyShield';
  biometricEnabled?: boolean;
  onUnlocked?: () => void;
  onPinSetupComplete?: () => void;
  onCancelSetup?: () => void;
  onResetComplete?: () => void;
}

const PIN_LENGTH = 4;

export function AppLockScreen({
  mode,
  biometricEnabled = true,
  onUnlocked,
  onPinSetupComplete,
  onCancelSetup,
  onResetComplete,
}: AppLockScreenProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const [pin, setPinInput] = useState('');
  const [firstPin, setFirstPin] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bioReady, setBioReady] = useState(false);

  useEffect(() => {
    setPinInput('');
    setFirstPin(null);
    setErrorMsg(null);

    if (mode === 'unlock' && biometricEnabled) {
      isBiometricAvailable().then(({ hasHardware, isEnrolled }) => {
        if (hasHardware && isEnrolled) {
          setBioReady(true);
          triggerBiometric();
        }
      });
    }
  }, [mode, biometricEnabled]);

  const triggerBiometric = async () => {
    const ok = await authenticateWithBiometrics(t('privacy.enterPinTitle'));
    if (ok && onUnlocked) {
      onUnlocked();
    }
  };

  const handleDigit = async (digit: string) => {
    if (pin.length >= PIN_LENGTH) return;
    const nextPin = pin + digit;
    setPinInput(nextPin);
    setErrorMsg(null);

    if (nextPin.length === PIN_LENGTH) {
      if (mode === 'unlock') {
        const valid = await verifyPin(nextPin);
        if (valid) {
          onUnlocked?.();
        } else {
          setErrorMsg(t('privacy.wrongPin'));
          setTimeout(() => setPinInput(''), 250);
        }
      } else if (mode === 'setup') {
        if (!firstPin) {
          setFirstPin(nextPin);
          setTimeout(() => setPinInput(''), 150);
        } else {
          if (firstPin === nextPin) {
            await setPin(nextPin);
            onPinSetupComplete?.();
          } else {
            setErrorMsg(t('privacy.pinMismatch'));
            setFirstPin(null);
            setTimeout(() => setPinInput(''), 250);
          }
        }
      }
    }
  };

  const handleBackspace = () => {
    if (pin.length > 0) {
      setPinInput(pin.slice(0, -1));
      setErrorMsg(null);
    }
  };

  const handleForgotPin = () => {
    Alert.alert(
      t('privacy.forgotPinTitle'),
      t('privacy.forgotPinDesc'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('privacy.resetAndClear'),
          style: 'destructive',
          onPress: async () => {
            await deleteAllUserData();
            onResetComplete?.();
          },
        },
      ]
    );
  };

  // Opaque Privacy Shield for Recent Apps Switcher
  if (mode === 'privacyShield') {
    return (
      <View style={[styles.shieldContainer, { backgroundColor: theme.colors.background }]}>
        <MaterialCommunityIcons name="shield-lock" size={72} color={theme.colors.primary} />
        <Text style={[styles.shieldTitle, { color: theme.colors.onSurface }]}>
          {t('privacy.shieldTitle')}
        </Text>
        <Text style={[styles.shieldSub, { color: theme.custom.textSecondary }]}>
          {t('privacy.shieldSubtitle')}
        </Text>
      </View>
    );
  }

  const title =
    mode === 'setup'
      ? firstPin
        ? t('privacy.confirmPinTitle')
        : t('privacy.setupPinTitle')
      : t('privacy.enterPinTitle');

  const subtitle =
    mode === 'setup'
      ? firstPin
        ? t('privacy.confirmPinSubtitle')
        : t('privacy.setupPinSubtitle')
      : t('privacy.enterPinSubtitle');

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {mode === 'setup' && onCancelSetup && (
        <TouchableOpacity onPress={onCancelSetup} style={styles.cancelTop}>
          <Text style={[styles.cancelText, { color: theme.colors.primary }]}>
            {t('common.cancel')}
          </Text>
        </TouchableOpacity>
      )}

      <View style={styles.header}>
        <View style={[styles.iconCircle, { backgroundColor: theme.colors.primaryContainer }]}>
          <MaterialCommunityIcons name="shield-lock-outline" size={40} color={theme.colors.primary} />
        </View>
        <Text style={[styles.title, { color: theme.colors.onSurface }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: theme.custom.textSecondary }]}>{subtitle}</Text>

        {/* PIN Dots */}
        <View style={styles.dotsRow}>
          {Array.from({ length: PIN_LENGTH }).map((_, i) => {
            const filled = i < pin.length;
            return (
              <View
                key={i}
                style={[
                  styles.dot,
                  {
                    borderColor: errorMsg ? theme.colors.error : theme.colors.primary,
                    backgroundColor: filled
                      ? errorMsg
                        ? theme.colors.error
                        : theme.colors.primary
                      : 'transparent',
                  },
                ]}
              />
            );
          })}
        </View>

        {errorMsg ? (
          <Text style={[styles.errorText, { color: theme.colors.error }]}>{errorMsg}</Text>
        ) : (
          <View style={{ height: 20 }} />
        )}
      </View>

      {/* Keypad */}
      <View style={styles.keypad}>
        {digits.map((d) => (
          <TouchableOpacity
            key={d}
            onPress={() => handleDigit(d)}
            style={[styles.keyBtn, { backgroundColor: theme.custom.surfaceVariant }]}
            activeOpacity={0.6}
          >
            <Text style={[styles.keyText, { color: theme.colors.onSurface }]}>{d}</Text>
          </TouchableOpacity>
        ))}

        {/* Bottom row: Biometric / Empty, 0, Backspace */}
        {mode === 'unlock' && bioReady ? (
          <TouchableOpacity
            onPress={triggerBiometric}
            style={[styles.keyBtn, { backgroundColor: theme.colors.primaryContainer }]}
            activeOpacity={0.6}
          >
            <MaterialCommunityIcons name="fingerprint" size={28} color={theme.colors.primary} />
          </TouchableOpacity>
        ) : (
          <View style={styles.keySpacer} />
        )}

        <TouchableOpacity
          onPress={() => handleDigit('0')}
          style={[styles.keyBtn, { backgroundColor: theme.custom.surfaceVariant }]}
          activeOpacity={0.6}
        >
          <Text style={[styles.keyText, { color: theme.colors.onSurface }]}>0</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleBackspace}
          style={[styles.keyBtn, { backgroundColor: theme.custom.surfaceVariant }]}
          activeOpacity={0.6}
        >
          <MaterialCommunityIcons name="backspace-outline" size={24} color={theme.colors.onSurface} />
        </TouchableOpacity>
      </View>

      {mode === 'unlock' && (
        <TouchableOpacity onPress={handleForgotPin} style={styles.forgotBtn}>
          <Text style={[styles.forgotText, { color: theme.colors.error }]}>
            {t('privacy.forgotPin')}
          </Text>
        </TouchableOpacity>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shieldContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  shieldTitle: {
    ...Typography.headlineMedium,
    fontWeight: '700',
    marginTop: Spacing.md,
  },
  shieldSub: {
    ...Typography.bodyMedium,
    marginTop: Spacing.xs,
  },
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9998,
    justifyContent: 'space-between',
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
  },
  cancelTop: {
    alignSelf: 'flex-end',
    padding: Spacing.sm,
  },
  cancelText: {
    ...Typography.labelLarge,
    fontWeight: '700',
  },
  header: {
    alignItems: 'center',
    marginTop: Spacing.lg,
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    ...Typography.titleLarge,
    fontWeight: '700',
    marginBottom: 4,
  },
  subtitle: {
    ...Typography.bodyMedium,
    textAlign: 'center',
    marginBottom: Spacing.lg,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
  },
  errorText: {
    ...Typography.bodySmall,
    fontWeight: '600',
    height: 20,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    maxWidth: 280,
    alignSelf: 'center',
    gap: Spacing.md,
  },
  keyBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    justifyContent: 'center',
    alignItems: 'center',
  },
  keySpacer: {
    width: 76,
    height: 76,
  },
  keyText: {
    fontSize: 26,
    fontWeight: '600',
  },
  forgotBtn: {
    alignSelf: 'center',
    padding: Spacing.sm,
  },
  forgotText: {
    ...Typography.labelLarge,
    fontWeight: '600',
  },
});

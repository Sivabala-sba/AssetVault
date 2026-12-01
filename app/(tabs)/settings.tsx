import React, { useState, useCallback } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Alert,
  TouchableOpacity,
  Linking,
  Modal,
} from 'react-native';
import { Text, Divider, RadioButton, Snackbar, Switch, Chip } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { useSettingsStore } from '../../src/store/settingsStore';
import { AppButton } from '../../src/components/common/AppButton';
import { AppTextField } from '../../src/components/common/AppTextField';
import { SectionHeader } from '../../src/components/common/SectionHeader';
import { Card } from '../../src/components/common/Card';
import { Spacing, Typography, Radius } from '../../src/theme/tokens';
import { assetRepository } from '../../src/db/assets';
import { SAMPLE_ASSETS } from '../../src/data/sampleData';
import { APP_CONFIG } from '../../src/constants/config';
import {
  getNotificationPermissionStatus,
  requestNotificationPermission,
  scheduleTestNotification,
  PermissionStatus,
} from '../../src/services/notifications';
import {
  getLockConfig,
  setLockConfig,
  isPinSet,
  disableAppLock,
  isBiometricAvailable,
  AppLockConfig,
  DEFAULT_LOCK_CONFIG,
  LockTimeoutSeconds,
} from '../../src/services/security';
import { exportAllDataAsZip, deleteAllUserData } from '../../src/services/dataExport';
import { AppLockScreen } from '../../src/components/security/AppLockScreen';
import { BatteryHelpModal } from '../../src/components/reminders/BatteryHelpModal';

type SnackState = { visible: boolean; message: string; isError?: boolean };

export default function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const {
    themePreference,
    setTheme,
    language,
    setLanguage,
    defaultNotificationTime,
    setDefaultNotificationTime,
    defaultAlertOffsets,
    setDefaultAlertOffsets,
    setHasCompletedOnboarding,
  } = useSettingsStore();

  const [loadingData, setLoadingData] = useState(false);
  const [clearingData, setClearingData] = useState(false);
  const [snack, setSnack] = useState<SnackState>({ visible: false, message: '' });

  // Notifications & Permissions State (Stage 3 & 11)
  const [permStatus, setPermStatus] = useState<PermissionStatus>('undetermined');
  const [cameraPerm, setCameraPerm] = useState<PermissionStatus>('undetermined');
  const [storagePerm, setStoragePerm] = useState<PermissionStatus>('undetermined');
  const [batteryHelpVisible, setBatteryHelpVisible] = useState(false);
  const [schedulingTest, setSchedulingTest] = useState(false);

  // Privacy & Security State (Stage 11)
  const [lockConfig, setLockConfigState] = useState<AppLockConfig>(DEFAULT_LOCK_CONFIG);
  const [pinExists, setPinExists] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [pinSetupVisible, setPinSetupVisible] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const refreshPermission = useCallback(async () => {
    try {
      const [notifStatus, camRes, medRes, cfg, hasPin, bio] = await Promise.all([
        getNotificationPermissionStatus(),
        ImagePicker.getCameraPermissionsAsync().catch(() => ({ status: 'undetermined' })),
        ImagePicker.getMediaLibraryPermissionsAsync().catch(() => ({ status: 'undetermined' })),
        getLockConfig(),
        isPinSet(),
        isBiometricAvailable(),
      ]);
      setPermStatus(notifStatus);
      setCameraPerm(
        camRes.status === 'granted'
          ? 'granted'
          : camRes.status === 'denied'
          ? 'denied'
          : 'undetermined'
      );
      setStoragePerm(
        medRes.status === 'granted'
          ? 'granted'
          : medRes.status === 'denied'
          ? 'denied'
          : 'undetermined'
      );
      setLockConfigState(cfg);
      setPinExists(hasPin);
      setBioAvailable(bio.hasHardware && bio.isEnrolled);
    } catch (e) {
      console.warn('Error checking permissions/security:', e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshPermission();
    }, [refreshPermission])
  );

  const handleRequestPermission = async () => {
    await requestNotificationPermission();
    await refreshPermission();
  };

  const handleTestNotification = async (seconds: number) => {
    setSchedulingTest(true);
    try {
      const id = await scheduleTestNotification(seconds);
      if (id) {
        showSnack(t('settings.testNotificationScheduled', { seconds }));
      } else {
        showSnack(t('errors.unknown'), true);
      }
    } catch (e) {
      console.error('Test notification failed:', e);
      showSnack(t('errors.unknown'), true);
    } finally {
      setSchedulingTest(false);
    }
  };

  const showSnack = (message: string, isError = false) => {
    setSnack({ visible: true, message, isError });
  };

  // ── Load Sample Data ───────────────────────────────────────────────────────
  const handleLoadSampleData = async () => {
    setLoadingData(true);
    try {
      const existing = await assetRepository.count();
      if (existing > 0) {
        showSnack(t('settings.sampleDataAlreadyLoaded'));
        return;
      }
      for (const asset of SAMPLE_ASSETS) {
        await assetRepository.insert(asset);
      }
      showSnack(t('settings.sampleDataLoaded'));
    } catch (e) {
      console.error('Load sample data failed:', e);
      showSnack(t('errors.saveFailed'), true);
    } finally {
      setLoadingData(false);
    }
  };

  // ── Export & Delete All Data (Stage 11) ────────────────────────────────────
  const handleExportZip = async () => {
    setExporting(true);
    try {
      await exportAllDataAsZip();
      showSnack(t('privacy.exportSuccess'));
    } catch (e) {
      console.error('Export zip failed:', e);
      showSnack(t('errors.unknown'), true);
    } finally {
      setExporting(false);
    }
  };

  const handleClearData = () => {
    setDeleteConfirmText('');
    setDeleteModalVisible(true);
  };

  const handleConfirmStrongDelete = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setClearingData(true);
    try {
      await deleteAllUserData();
      setDeleteModalVisible(false);
      await refreshPermission();
      showSnack(t('settings.dataCleared'));
    } catch (e) {
      console.error('Clear data failed:', e);
      showSnack(t('errors.deleteFailed'), true);
    } finally {
      setClearingData(false);
    }
  };

  const formatPermLabel = (st: PermissionStatus) =>
    st === 'granted'
      ? t('privacy.permGranted')
      : st === 'denied'
      ? t('privacy.permDenied')
      : t('privacy.permUndetermined');

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <SectionHeader title={t('settings.title')} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* ── App Lock & Security (Stage 11) ── */}
        <SettingsGroupLabel label={t('privacy.sectionSecurity')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <SettingsRow
            icon="shield-lock-outline"
            title={t('privacy.appLock')}
            subtitle={t('privacy.appLockDesc')}
            theme={theme}
          >
            <View style={{ flexDirection: 'row', gap: Spacing.xs }}>
              {pinExists && lockConfig.enabled ? (
                <>
                  <AppButton
                    label={t('privacy.changePin')}
                    onPress={() => setPinSetupVisible(true)}
                    variant="outline"
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    label={t('privacy.disableLock')}
                    onPress={async () => {
                      await disableAppLock();
                      await refreshPermission();
                      showSnack(t('privacy.pinDisabled'));
                    }}
                    variant="danger"
                    style={{ flex: 1 }}
                  />
                </>
              ) : (
                <AppButton
                  label={t('privacy.enablePin')}
                  onPress={() => setPinSetupVisible(true)}
                  variant="primary"
                  icon="lock-plus-outline"
                />
              )}
            </View>
          </SettingsRow>

          {pinExists && lockConfig.enabled && (
            <>
              <Divider style={styles.divider} />
              <View style={styles.switchRow}>
                <View style={{ flex: 1, marginRight: Spacing.sm }}>
                  <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                    {t('privacy.biometricUnlock')}
                  </Text>
                  {!bioAvailable && (
                    <Text style={[styles.rowSubtitle, { color: theme.custom.textSecondary }]}>
                      {t('privacy.biometricUnavailable')}
                    </Text>
                  )}
                </View>
                <Switch
                  value={lockConfig.biometricEnabled && bioAvailable}
                  disabled={!bioAvailable}
                  onValueChange={async (val) => {
                    const next = await setLockConfig({ biometricEnabled: val });
                    setLockConfigState(next);
                  }}
                  color={theme.colors.primary}
                />
              </View>

              <Divider style={styles.divider} />
              <View style={styles.timeoutBox}>
                <Text style={[styles.rowTitle, { color: theme.colors.onSurface, marginBottom: Spacing.xs }]}>
                  {t('privacy.lockTimeout')}
                </Text>
                <View style={styles.timeoutRow}>
                  {(
                    [
                      { sec: 0, label: t('privacy.timeoutImmediate') },
                      { sec: 60, label: t('privacy.timeout1Min') },
                      { sec: 300, label: t('privacy.timeout5Min') },
                    ] as { sec: LockTimeoutSeconds; label: string }[]
                  ).map((opt) => (
                    <Chip
                      key={opt.sec}
                      selected={lockConfig.timeoutSeconds === opt.sec}
                      onPress={async () => {
                        const next = await setLockConfig({ timeoutSeconds: opt.sec });
                        setLockConfigState(next);
                      }}
                      compact
                    >
                      {opt.label}
                    </Chip>
                  ))}
                </View>
              </View>
            </>
          )}
        </Card>

        {/* ── Device Permissions (Stage 11) ── */}
        <SettingsGroupLabel label={t('privacy.sectionPermissions')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <SettingsRow
            icon="camera-outline"
            title={t('privacy.cameraPerm')}
            subtitle={formatPermLabel(cameraPerm)}
            theme={theme}
          />
          <Divider style={styles.divider} />
          <SettingsRow
            icon="folder-image"
            title={t('privacy.storagePerm')}
            subtitle={formatPermLabel(storagePerm)}
            theme={theme}
          />
          <Divider style={styles.divider} />
          <SettingsRow
            icon="bell-outline"
            title={t('privacy.notificationsPerm')}
            subtitle={formatPermLabel(permStatus)}
            theme={theme}
          >
            <AppButton
              label={t('privacy.openSystemSettings')}
              onPress={() => Linking.openSettings()}
              variant="outline"
              icon="cog-outline"
            />
          </SettingsRow>
        </Card>

        {/* ── Where Your Data Lives (Stage 11) ── */}
        <SettingsGroupLabel label={t('privacy.sectionPrivacyInfo')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <SettingsRow
            icon="shield-check-outline"
            title={t('privacy.privacyExplainTitle')}
            subtitle={t('privacy.privacyExplainBody')}
            theme={theme}
          />
        </Card>

        {/* ── Data & Storage ── */}
        <SettingsGroupLabel label={t('settings.sectionData')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          {/* Export My Data (.zip) */}
          <SettingsRow
            icon="folder-zip-outline"
            title={t('privacy.exportZip')}
            subtitle={t('privacy.exportZipDesc')}
            theme={theme}
          >
            <AppButton
              label={t('privacy.exportZip')}
              onPress={handleExportZip}
              variant="primary"
              loading={exporting}
              disabled={exporting || clearingData}
              icon="export-variant"
            />
          </SettingsRow>

          <Divider style={styles.divider} />

          {/* Load Sample Data */}
          <SettingsRow
            icon="database-import-outline"
            title={t('settings.loadSampleData')}
            subtitle={t('settings.loadSampleDataDesc')}
            theme={theme}
          >
            <AppButton
              label={t('settings.loadSampleData')}
              onPress={handleLoadSampleData}
              variant="primary"
              loading={loadingData}
              disabled={loadingData || clearingData}
              icon="download-outline"
            />
          </SettingsRow>

          <Divider style={styles.divider} />

          {/* Clear All Data */}
          <SettingsRow
            icon="trash-can-outline"
            title={t('settings.clearAllData')}
            subtitle={t('settings.clearAllDataDesc')}
            theme={theme}
          >
            <AppButton
              label={t('settings.clearAllData')}
              onPress={handleClearData}
              variant="danger"
              loading={clearingData}
              disabled={loadingData || clearingData}
              icon="delete-outline"
            />
          </SettingsRow>
        </Card>

        {/* ── Notifications & Reminders (Stage 3) ── */}
        <SettingsGroupLabel label={t('settings.sectionNotifications')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          {/* Permission Status */}
          <SettingsRow
            icon="bell-ring-outline"
            title={t('settings.notificationPermission')}
            subtitle={
              permStatus === 'granted'
                ? t('settings.permissionGranted')
                : permStatus === 'denied'
                ? t('settings.permissionDenied')
                : t('settings.permissionUndetermined')
            }
            theme={theme}
          >
            {permStatus !== 'granted' && (
              <AppButton
                label={t('reminders.permissionEnable')}
                onPress={handleRequestPermission}
                variant="primary"
                icon="bell-check-outline"
              />
            )}
          </SettingsRow>

          <Divider style={styles.divider} />

          {/* Quick Notification Test (60 sec & 10 sec) */}
          <View style={styles.testSection}>
            <View style={styles.rowHeader}>
              <MaterialCommunityIcons
                name="timer-outline"
                size={22}
                color={theme.custom.textSecondary}
                style={styles.rowIcon}
              />
              <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                {t('settings.testNotification')}
              </Text>
            </View>
            <View style={styles.testBtnRow}>
              <AppButton
                label={t('settings.testNotification')}
                onPress={() => handleTestNotification(60)}
                variant="outline"
                disabled={schedulingTest}
                icon="bell-outline"
                style={{ flex: 1 }}
              />
              <AppButton
                label={t('settings.testNotification10s')}
                onPress={() => handleTestNotification(10)}
                variant="outline"
                disabled={schedulingTest}
                icon="timer-sand"
                style={{ flex: 1 }}
              />
            </View>
          </View>

          <Divider style={styles.divider} />

          {/* Battery Optimisation Guide */}
          <SettingsRow
            icon="battery-charging-wireless"
            title={t('settings.batteryGuide')}
            subtitle={t('settings.batteryGuideDesc')}
            theme={theme}
          >
            <AppButton
              label={t('common.select')}
              onPress={() => setBatteryHelpVisible(true)}
              variant="outline"
              icon="information-outline"
            />
          </SettingsRow>
        </Card>

        {/* ── Appearance ── */}
        <SettingsGroupLabel label={t('settings.sectionAppearance')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <View style={styles.rowHeader}>
            <MaterialCommunityIcons
              name="theme-light-dark"
              size={22}
              color={theme.custom.textSecondary}
              style={styles.rowIcon}
            />
            <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
              {t('settings.theme')}
            </Text>
          </View>

          <RadioButton.Group
            onValueChange={(val) => setTheme(val as 'system' | 'light' | 'dark')}
            value={themePreference}
          >
            {[
              { value: 'system', label: t('settings.themeSystem') },
              { value: 'light',  label: t('settings.themeLight') },
              { value: 'dark',   label: t('settings.themeDark') },
            ].map((opt) => (
              <RadioButton.Item
                key={opt.value}
                value={opt.value}
                label={opt.label}
                style={styles.radioItem}
                labelStyle={{ color: theme.colors.onSurface }}
              />
            ))}
          </RadioButton.Group>
        </Card>

        {/* ── Notification Defaults (Stage 12) ── */}
        <SettingsGroupLabel label={t('preferences.sectionNotificationDefaults')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <View style={styles.timeoutBox}>
            <Text style={[styles.rowTitle, { color: theme.colors.onSurface, marginBottom: Spacing.xs }]}>
              {t('preferences.defaultTime')}
            </Text>
            <View style={styles.timeoutRow}>
              {['08:00', '09:00', '10:00', '18:00'].map((tm) => (
                <Chip
                  key={tm}
                  selected={defaultNotificationTime === tm}
                  onPress={() => setDefaultNotificationTime(tm)}
                  compact
                >
                  {tm}
                </Chip>
              ))}
            </View>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.timeoutBox}>
            <Text style={[styles.rowTitle, { color: theme.colors.onSurface, marginBottom: Spacing.xs }]}>
              {t('preferences.defaultOffsets')}
            </Text>
            <View style={styles.timeoutRow}>
              {[60, 30, 14, 7, 3, 1].map((days) => {
                const active = defaultAlertOffsets.includes(days);
                return (
                  <Chip
                    key={days}
                    selected={active}
                    onPress={() => {
                      const next = active
                        ? defaultAlertOffsets.filter((d) => d !== days)
                        : [...defaultAlertOffsets, days].sort((a, b) => b - a);
                      if (next.length > 0) setDefaultAlertOffsets(next);
                    }}
                    compact
                  >
                    {t('reminders.offsetDays', { count: days })}
                  </Chip>
                );
              })}
            </View>
          </View>
        </Card>

        {/* ── Language (Stage 12) ── */}
        <SettingsGroupLabel label={t('preferences.sectionLanguage')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <RadioButton.Group
            onValueChange={(val) => setLanguage(val as 'en' | 'ta')}
            value={language}
          >
            <RadioButton.Item
              value="en"
              label={t('preferences.english')}
              style={styles.radioItem}
              labelStyle={{ color: theme.colors.onSurface }}
            />
            <RadioButton.Item
              value="ta"
              label={t('preferences.tamil')}
              style={styles.radioItem}
              labelStyle={{ color: theme.colors.onSurface }}
            />
          </RadioButton.Group>
        </Card>

        {/* ── About ── */}
        <SettingsGroupLabel label={t('settings.sectionAbout')} theme={theme} />

        <Card style={styles.card} variant="outlined">
          <SettingsRow
            icon="shield-lock-outline"
            title={t('settings.about')}
            subtitle={t('settings.aboutDesc')}
            theme={theme}
          />
          <Divider style={styles.divider} />
          <SettingsRow
            icon="hand-wave-outline"
            title={t('preferences.replayOnboarding')}
            subtitle={t('preferences.replayOnboardingDesc')}
            theme={theme}
          >
            <AppButton
              label={t('preferences.replayOnboarding')}
              onPress={() => setHasCompletedOnboarding(false)}
              variant="outline"
              icon="play-circle-outline"
            />
          </SettingsRow>
          <Divider style={styles.divider} />
          <SettingsRow
            icon="information-outline"
            title={t('settings.appVersion')}
            subtitle={APP_CONFIG.version}
            theme={theme}
          />
        </Card>
      </ScrollView>

      <Snackbar
        visible={snack.visible}
        onDismiss={() => setSnack((s) => ({ ...s, visible: false }))}
        duration={3000}
        style={{ backgroundColor: snack.isError ? theme.colors.error : '#323232' }}
      >
        <Text style={{ color: '#fff' }}>{snack.message}</Text>
      </Snackbar>

      <BatteryHelpModal
        visible={batteryHelpVisible}
        onClose={() => setBatteryHelpVisible(false)}
      />

      {/* Strong Confirmation Modal for Delete All Data (Stage 11) */}
      <Modal
        visible={deleteModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setDeleteModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.deleteModal, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.deleteTitle, { color: theme.colors.error }]}>
              {t('privacy.deleteAllStrongTitle')}
            </Text>
            <Text style={[styles.deleteDesc, { color: theme.colors.onSurface }]}>
              {t('privacy.deleteAllStrongDesc')}
            </Text>
            <Text style={[styles.typeHint, { color: theme.custom.textSecondary }]}>
              {t('privacy.typeDeleteHint')}
            </Text>
            <AppTextField
              label={t('privacy.deleteConfirmWord')}
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              autoCapitalize="characters"
            />
            <View style={styles.deleteBtnRow}>
              <AppButton
                label={t('common.cancel')}
                variant="outline"
                onPress={() => setDeleteModalVisible(false)}
                style={{ flex: 1 }}
              />
              <AppButton
                label={t('settings.clearConfirmAction')}
                variant="danger"
                loading={clearingData}
                disabled={deleteConfirmText.trim().toUpperCase() !== 'DELETE' || clearingData}
                onPress={handleConfirmStrongDelete}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* PIN Setup Modal (Stage 11) */}
      {pinSetupVisible && (
        <Modal visible animationType="slide" onRequestClose={() => setPinSetupVisible(false)}>
          <AppLockScreen
            mode="setup"
            onPinSetupComplete={async () => {
              setPinSetupVisible(false);
              await refreshPermission();
              showSnack(t('privacy.pinEnabled'));
            }}
            onCancelSetup={() => setPinSetupVisible(false)}
          />
        </Modal>
      )}
    </SafeAreaView>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SettingsGroupLabel({
  label,
  theme,
}: {
  label: string;
  theme: ReturnType<typeof useAppTheme>;
}) {
  return (
    <Text style={[styles.groupLabel, { color: theme.colors.primary }]}>{label}</Text>
  );
}

function SettingsRow({
  icon,
  title,
  subtitle,
  theme,
  children,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  theme: ReturnType<typeof useAppTheme>;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.settingsRow}>
      <View style={styles.rowHeader}>
        <MaterialCommunityIcons
          name={icon as any}
          size={22}
          color={theme.custom.textSecondary}
          style={styles.rowIcon}
        />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>{title}</Text>
          {subtitle ? (
            <Text style={[styles.rowSubtitle, { color: theme.custom.textSecondary }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {children ? <View style={styles.rowAction}>{children}</View> : null}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxxl,
  },
  card: {
    marginBottom: Spacing.lg,
    padding: 0,
    overflow: 'hidden',
  },
  groupLabel: {
    ...Typography.labelLarge,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: Spacing.xl,
    marginBottom: Spacing.sm,
    marginLeft: Spacing.xs,
  },
  divider: {
    marginHorizontal: Spacing.lg,
  },
  settingsRow: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: Spacing.sm,
  },
  rowIcon: {
    marginRight: Spacing.md,
    marginTop: 2,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    ...Typography.titleLarge,
    marginBottom: 2,
  },
  rowSubtitle: {
    ...Typography.bodySmall,
  },
  rowAction: {
    marginTop: Spacing.sm,
  },
  radioItem: {
    paddingVertical: Spacing.xs,
  },
  comingSoon: {
    ...Typography.bodySmall,
    textAlign: 'center',
    marginTop: Spacing.xl,
    fontStyle: 'italic',
  },
  testSection: {
    padding: Spacing.md,
  },
  testBtnRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
  },
  timeoutBox: {
    padding: Spacing.md,
  },
  timeoutRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  deleteModal: {
    width: '100%',
    maxWidth: 400,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  deleteTitle: {
    ...Typography.titleMedium,
    fontWeight: '700',
  },
  deleteDesc: {
    ...Typography.bodySmall,
  },
  typeHint: {
    ...Typography.labelMedium,
    fontWeight: '600',
    marginTop: Spacing.xs,
  },
  deleteBtnRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
});

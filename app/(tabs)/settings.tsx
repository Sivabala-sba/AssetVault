import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  Modal,
  Alert,
} from 'react-native';
import {
  Text,
  Divider,
  RadioButton,
  Snackbar,
  Switch,
  Chip,
  ActivityIndicator,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { useSettingsStore } from '../../src/store/settingsStore';
import { AppButton } from '../../src/components/common/AppButton';
import { AppTextField } from '../../src/components/common/AppTextField';
import { Card } from '../../src/components/common/Card';
import { FontFamily, Palette, Spacing, Typography, Radius } from '../../src/theme/tokens';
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
import {
  detectEncryptedBackup,
  inspectBackupZip,
  executeBackupImport,
  undoLastReplaceImport,
  verifyBackupFile,
  cleanupTempCacheZip,
  PreparedBackupImport,
  ImportProgress,
  ImportExecutionResult,
} from '../../src/services/dataImport';
import { pickBackupZipFile, PickedZipResult } from '../../src/services/documents';
import { BackupImportMode, BackupValidationError } from '../../src/logic/backup';
import {
  BackupCryptoError,
  evaluatePassphraseStrength,
  PassphraseRateLimiter,
} from '../../src/logic/backupCrypto';
import { formatIndianDate } from '../../src/logic/formatting';
import { MAX_DISPLAY_NAME_LENGTH, sanitizeDisplayName } from '../../src/logic/profile';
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
    displayName,
    setDisplayName,
    clearProfileSettings,
  } = useSettingsStore();

  const [nameModalVisible, setNameModalVisible] = useState(false);
  const [draftDisplayName, setDraftDisplayName] = useState('');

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

  // Backup Import State (Stage A)
  const [inspectingBackup, setInspectingBackup] = useState(false);
  const [preparedBackup, setPreparedBackup] = useState<PreparedBackupImport | null>(null);
  const [importMode, setImportMode] = useState<BackupImportMode>('merge');
  const [replaceConfirmText, setReplaceConfirmText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [importResult, setImportResult] = useState<ImportExecutionResult | null>(null);
  const importCancelledRef = useRef(false);

  // Stage B: Encrypted Backup Export / Passphrase Prompt / Verify State
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [protectWithPassphrase, setProtectWithPassphrase] = useState(true);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportConfirmPassphrase, setExportConfirmPassphrase] = useState('');
  const [exportProgressLabel, setExportProgressLabel] = useState<string | null>(null);

  const [pendingEncryptedPick, setPendingEncryptedPick] = useState<{
    picked: PickedZipResult;
    purpose: 'import' | 'verify';
  } | null>(null);
  const [importPassphrase, setImportPassphrase] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const rateLimiterRef = useRef(new PassphraseRateLimiter());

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

  // ── Export & Delete All Data (Stage 11, Stage A & Stage B) ─────────────────
  const handleOpenExportModal = () => {
    setProtectWithPassphrase(true);
    setExportPassphrase('');
    setExportConfirmPassphrase('');
    setExportProgressLabel(null);
    setExportModalVisible(true);
  };

  const handleConfirmExport = async () => {
    const usePassphrase = protectWithPassphrase;
    if (usePassphrase) {
      const { validLength } = evaluatePassphraseStrength(exportPassphrase);
      if (!validLength || exportPassphrase !== exportConfirmPassphrase) {
        return;
      }
    }

    setExporting(true);
    setExportProgressLabel(t('backup.progressZipping'));
    try {
      const result = await exportAllDataAsZip({
        passphrase: usePassphrase ? exportPassphrase : undefined,
        onProgress: (phase, current, total) => {
          if (phase === 'zipping') {
            setExportProgressLabel(t('backup.progressZipping'));
          } else {
            setExportProgressLabel(t('backup.progressEncrypting', { current, total }));
          }
        },
      });
      setExportPassphrase('');
      setExportConfirmPassphrase('');
      setExportModalVisible(false);
      if (result.skippedCount > 0) {
        showSnack(t('backup.exportSkipped', { count: result.skippedCount }));
      } else {
        showSnack(t('privacy.exportSuccess'));
      }
    } catch (e) {
      console.error('Export failed:', e);
      showSnack(t('errors.unknown'), true);
    } finally {
      setExporting(false);
      setExportProgressLabel(null);
      setExportPassphrase('');
      setExportConfirmPassphrase('');
    }
  };

  const mapBackupErrorMessage = (err: unknown): string => {
    if (err instanceof Error && err.message === 'NOT_A_ZIP_FILE') {
      return t('backup.errNotZip');
    }
    if (err instanceof BackupCryptoError) {
      if (err.code === 'UNSUPPORTED_FORMAT') {
        return t('backup.errUnsupportedVersion');
      }
      return t('backup.errWrongPassphraseOrCorrupted');
    }
    if (err instanceof BackupValidationError) {
      switch (err.code) {
        case 'FILE_TOO_LARGE':
          return t('backup.errTooLarge');
        case 'INVALID_ZIP':
          return t('backup.errInvalidZip');
        case 'UNSUPPORTED_SCHEMA_VERSION':
          return t('backup.errUnsupportedVersion');
        case 'UNSAFE_ZIP_ENTRY':
          return t('backup.errUnsafeZip');
        case 'MISSING_DOCUMENTS':
          return t('backup.errMissingDocs', { count: err.details?.length || 1 });
        default:
          return t('backup.errNotAssetVault');
      }
    }
    return t('errors.unknown');
  };

  const handlePickBackup = async (purpose: 'import' | 'verify') => {
    setInspectingBackup(true);
    let pickedUri: string | undefined;
    try {
      const picked = await pickBackupZipFile();
      if (!picked) return;
      pickedUri = picked.uri;

      const isEncrypted = await detectEncryptedBackup(picked.uri, picked.name, picked.size);
      if (isEncrypted) {
        setImportPassphrase('');
        setUnlockError(null);
        setPendingEncryptedPick({ picked, purpose });
        return;
      }

      if (purpose === 'verify') {
        const verified = await verifyBackupFile(picked.uri, picked.name, picked.size);
        Alert.alert(
          t('backup.verifySuccessTitle'),
          t('backup.verifySuccessBody', {
            assets: verified.backup.counts.assets,
            documents: verified.backup.counts.documents,
            reminders: verified.backup.counts.reminders,
            date: formatIndianDate(verified.backup.exportedAt.slice(0, 10)),
          })
        );
      } else {
        const prepared = await inspectBackupZip(picked.uri, picked.name, picked.size);
        setImportMode('merge');
        setReplaceConfirmText('');
        setImportProgress(null);
        setImportResult(null);
        setPreparedBackup(prepared);
      }
    } catch (err) {
      if (pickedUri) {
        await cleanupTempCacheZip(pickedUri);
      }
      Alert.alert(t('common.error'), mapBackupErrorMessage(err));
    } finally {
      setInspectingBackup(false);
    }
  };

  const handleUnlockAndContinue = async () => {
    if (!pendingEncryptedPick) return;
    const cooldown = rateLimiterRef.current.getRemainingCooldownSeconds();
    if (cooldown > 0) {
      setUnlockError(t('backup.errRateLimited', { seconds: cooldown }));
      return;
    }

    const { picked, purpose } = pendingEncryptedPick;
    setUnlocking(true);
    setUnlockError(null);
    try {
      if (purpose === 'verify') {
        const verified = await verifyBackupFile(
          picked.uri,
          picked.name,
          picked.size,
          importPassphrase
        );
        rateLimiterRef.current.reset();
        setImportPassphrase('');
        setPendingEncryptedPick(null);
        Alert.alert(
          t('backup.verifySuccessTitle'),
          t('backup.verifySuccessBody', {
            assets: verified.backup.counts.assets,
            documents: verified.backup.counts.documents,
            reminders: verified.backup.counts.reminders,
            date: formatIndianDate(verified.backup.exportedAt.slice(0, 10)),
          })
        );
      } else {
        const prepared = await inspectBackupZip(
          picked.uri,
          picked.name,
          picked.size,
          importPassphrase
        );
        rateLimiterRef.current.reset();
        setImportPassphrase('');
        setPendingEncryptedPick(null);
        setImportMode('merge');
        setReplaceConfirmText('');
        setImportProgress(null);
        setImportResult(null);
        setPreparedBackup(prepared);
      }
    } catch (err) {
      if (err instanceof BackupCryptoError && err.code === 'WRONG_PASSPHRASE_OR_CORRUPTED') {
        const waitSec = rateLimiterRef.current.recordFailure();
        setUnlockError(
          waitSec > 0
            ? t('backup.errRateLimited', { seconds: waitSec })
            : t('backup.errWrongPassphraseOrCorrupted')
        );
      } else {
        await cleanupTempCacheZip(picked.uri);
        setImportPassphrase('');
        setPendingEncryptedPick(null);
        Alert.alert(t('common.error'), mapBackupErrorMessage(err));
      }
    } finally {
      setUnlocking(false);
    }
  };

  const handleCancelPassphrasePrompt = async () => {
    if (pendingEncryptedPick?.picked.uri) {
      await cleanupTempCacheZip(pendingEncryptedPick.picked.uri);
    }
    setImportPassphrase('');
    setUnlockError(null);
    setPendingEncryptedPick(null);
  };

  const handleStartImport = async () => {
    if (!preparedBackup) return;
    if (importMode === 'replace' && replaceConfirmText.trim().toUpperCase() !== 'REPLACE') {
      return;
    }

    importCancelledRef.current = false;
    setImporting(true);
    setImportProgress({ phase: 'extracting', current: 0, total: Math.max(preparedBackup.entriesToExtract.size, 1) });
    try {
      const result = await executeBackupImport(preparedBackup, importMode, {
        onProgress: (p) => setImportProgress(p),
        isCancelled: () => importCancelledRef.current,
      });
      setImportResult(result);
      await refreshPermission();
    } catch (err: any) {
      if (err?.message !== 'IMPORT_CANCELLED') {
        Alert.alert(t('common.error'), mapBackupErrorMessage(err));
      }
      setPreparedBackup(null);
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleCloseBackupModal = async () => {
    if (importing) {
      importCancelledRef.current = true;
    }
    if (preparedBackup?.zipUri) {
      await cleanupTempCacheZip(preparedBackup.zipUri);
    }
    setPreparedBackup(null);
    setImportResult(null);
    setImportProgress(null);
  };

  const handleUndoReplace = async () => {
    setImporting(true);
    setImportProgress({ phase: 'database', current: 0, total: 1 });
    try {
      await undoLastReplaceImport((p) => setImportProgress(p));
      await refreshPermission();
      setPreparedBackup(null);
      setImportResult(null);
      showSnack(t('backup.undoSuccess'));
    } catch (err) {
      Alert.alert(t('common.error'), mapBackupErrorMessage(err));
    } finally {
      setImporting(false);
      setImportProgress(null);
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
      await clearProfileSettings();
      setDeleteModalVisible(false);
      await refreshPermission();
      showSnack(t('settings.dataCleared'));
    } catch (e) {
      console.error('Failed to clear all data:', e);
      showSnack(t('errors.deleteFailed'), true);
    } finally {
      setClearingData(false);
    }
  };

  const handleOpenNameModal = () => {
    setDraftDisplayName(displayName || '');
    setNameModalVisible(true);
  };

  const handleSaveDisplayName = async () => {
    const cleaned = sanitizeDisplayName(draftDisplayName);
    await setDisplayName(cleaned);
    setNameModalVisible(false);
  };

  const handleClearDisplayName = async () => {
    await setDisplayName(null);
    setDraftDisplayName('');
    setNameModalVisible(false);
  };

  const formatPermLabel = (st: PermissionStatus) =>
    st === 'granted'
      ? t('privacy.permGranted')
      : st === 'denied'
      ? t('privacy.permDenied')
      : t('privacy.permUndetermined');

  const cardShadow = {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: theme.dark ? 0.25 : 0.05,
    shadowRadius: 16,
    elevation: 2,
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <View style={styles.headerTextCol}>
            <Text style={[styles.headerTitle, { color: theme.colors.onSurface }]}>
              {t('settings.title')}
            </Text>
            <Text style={[styles.headerSubtitle, { color: theme.custom.textSecondary }]}>
              {t('settings.subtitle')}
            </Text>
          </View>
          <View
            style={[
              styles.headerBadge,
              { backgroundColor: theme.colors.surface },
              cardShadow,
            ]}
          >
            <MaterialCommunityIcons
              name="shield-lock"
              size={20}
              color={theme.colors.primary}
            />
          </View>
        </View>

        {/* Privacy Highlight Banner */}
        <View style={styles.bannerShadowWrap}>
          <LinearGradient
            colors={['#1E3A8A', '#1E40AF', '#1D4ED8']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.privacyBanner}
          >
            <View style={styles.bannerCircle} pointerEvents="none" />
            <View style={styles.bannerRow}>
              <View style={styles.bannerIconCircle}>
                <MaterialCommunityIcons name="shield-check" size={20} color="#FFFFFF" />
              </View>
              <View style={styles.bannerTextCol}>
                <Text style={styles.bannerTitle}>{t('privacy.privacyExplainTitle')}</Text>
                <Text style={styles.bannerBody}>{t('privacy.privacyExplainBody')}</Text>
              </View>
            </View>
          </LinearGradient>
        </View>

        {/* ── Section 0: Profile ── */}
        <SettingsGroupLabel label={t('profile.sectionTitle')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.circleIcon44,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="account-outline"
                  size={22}
                  color={theme.colors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                  {t('profile.displayNameLabel')}
                </Text>
                <Text
                  style={[
                    styles.cardDesc,
                    { color: displayName ? theme.colors.onSurfaceVariant : theme.colors.outline },
                  ]}
                  numberOfLines={1}
                >
                  {displayName || t('profile.displayNameNotSet')}
                </Text>
              </View>
              <AppButton
                label={t('common.edit')}
                variant="outline"
                onPress={handleOpenNameModal}
              />
            </View>
          </View>
        </Card>

        {/* ── Section 1: App Lock & Security ── */}
        <SettingsGroupLabel label={t('privacy.sectionSecurity')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.circleIcon44,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="lock"
                  size={22}
                  color={theme.colors.primary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('privacy.appLock')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('privacy.appLockDesc')}
                </Text>
              </View>
            </View>

            {pinExists && lockConfig.enabled ? (
              <View style={styles.twoBtnRow}>
                <TouchableOpacity
                  onPress={() => setPinSetupVisible(true)}
                  activeOpacity={0.8}
                  style={[
                    styles.pillActionBtn,
                    { backgroundColor: theme.custom.surfaceVariant, flex: 1 },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="key-change"
                    size={17}
                    color={theme.colors.onSurface}
                  />
                  <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                    {t('privacy.changePin')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={async () => {
                    await disableAppLock();
                    await refreshPermission();
                    showSnack(t('privacy.pinDisabled'));
                  }}
                  activeOpacity={0.8}
                  style={[
                    styles.pillActionBtn,
                    { backgroundColor: theme.custom.statusDanger, flex: 1 },
                  ]}
                >
                  <MaterialCommunityIcons name="lock-open-outline" size={17} color="#FFFFFF" />
                  <Text style={[styles.pillActionText, { color: '#FFFFFF' }]}>
                    {t('privacy.disableLock')}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => setPinSetupVisible(true)}
                activeOpacity={0.85}
                style={[
                  styles.pillActionBtn,
                  { backgroundColor: theme.colors.primary },
                ]}
              >
                <MaterialCommunityIcons name="lock-plus-outline" size={18} color="#FFFFFF" />
                <Text style={[styles.pillActionText, { color: '#FFFFFF' }]}>
                  {t('privacy.enablePin')}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {pinExists && lockConfig.enabled && (
            <>
              <Divider style={styles.divider} />
              <View style={styles.switchRow}>
                <View style={{ flex: 1, marginRight: Spacing.sm }}>
                  <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                    {t('privacy.biometricUnlock')}
                  </Text>
                  {!bioAvailable && (
                    <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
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
              <View style={styles.cardInnerPad}>
                <Text style={[styles.rowTitle, { color: theme.colors.onSurface, marginBottom: 8 }]}>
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

        {/* ── Section 2: Device Permissions ── */}
        <SettingsGroupLabel label={t('privacy.sectionPermissions')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <PermissionRow
              icon="camera-outline"
              label={t('privacy.cameraPerm')}
              status={cameraPerm}
              statusLabel={formatPermLabel(cameraPerm)}
              theme={theme}
            />
            <Divider style={styles.rowDivider} />
            <PermissionRow
              icon="folder-outline"
              label={t('privacy.storagePerm')}
              status={storagePerm}
              statusLabel={formatPermLabel(storagePerm)}
              theme={theme}
            />
            <Divider style={styles.rowDivider} />
            <PermissionRow
              icon="bell-ring-outline"
              label={t('privacy.notificationsPerm')}
              status={permStatus}
              statusLabel={formatPermLabel(permStatus)}
              theme={theme}
            />

            <TouchableOpacity
              onPress={() => Linking.openSettings()}
              activeOpacity={0.8}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant, marginTop: Spacing.md },
              ]}
            >
              <MaterialCommunityIcons
                name="cog-outline"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {t('privacy.openSystemSettings')}
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* ── Section 3: Data & Storage ── */}
        <SettingsGroupLabel label={t('settings.sectionData')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          {/* Export My Data */}
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="folder-zip-outline"
                  size={20}
                  color={theme.colors.primary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('privacy.exportZip')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('privacy.exportZipDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleOpenExportModal}
              disabled={exporting || clearingData}
              activeOpacity={0.85}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.colors.primary },
                (exporting || clearingData) && styles.btnDisabled,
              ]}
            >
              <MaterialCommunityIcons name="export-variant" size={18} color="#FFFFFF" />
              <Text style={[styles.pillActionText, { color: '#FFFFFF' }]}>
                {exporting ? t('common.loading') : t('privacy.exportZip')}
              </Text>
            </TouchableOpacity>
          </View>

          <Divider style={styles.divider} />

          {/* Import from Backup (.avbackup / .zip) */}
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="database-import-outline"
                  size={20}
                  color={theme.colors.primary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('backup.importTitle')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('backup.importDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => handlePickBackup('import')}
              disabled={inspectingBackup || importing || clearingData}
              activeOpacity={0.8}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant },
                (inspectingBackup || importing || clearingData) && styles.btnDisabled,
              ]}
            >
              <MaterialCommunityIcons
                name="folder-open-outline"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {inspectingBackup ? t('common.loading') : t('backup.importTitle')}
              </Text>
            </TouchableOpacity>
          </View>

          <Divider style={styles.divider} />

          {/* Verify My Backup */}
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.custom.statusActiveBg },
                ]}
              >
                <MaterialCommunityIcons
                  name="shield-check-outline"
                  size={20}
                  color={theme.custom.statusActive}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('backup.verifyTitle')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('backup.verifyDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => handlePickBackup('verify')}
              disabled={inspectingBackup || importing || clearingData}
              activeOpacity={0.8}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant },
                (inspectingBackup || importing || clearingData) && styles.btnDisabled,
              ]}
            >
              <MaterialCommunityIcons
                name="check-decagram-outline"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {t('backup.verifyTitle')}
              </Text>
            </TouchableOpacity>
          </View>

          <Divider style={styles.divider} />

          {/* Load Sample Data */}
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.custom.surfaceVariant },
                ]}
              >
                <MaterialCommunityIcons
                  name="database-outline"
                  size={20}
                  color={theme.custom.textSecondary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('settings.loadSampleData')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('settings.loadSampleDataDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleLoadSampleData}
              disabled={loadingData || clearingData}
              activeOpacity={0.8}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant },
                (loadingData || clearingData) && styles.btnDisabled,
              ]}
            >
              <MaterialCommunityIcons
                name="download-outline"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {loadingData ? t('common.loading') : t('settings.loadSampleData')}
              </Text>
            </TouchableOpacity>
          </View>

          <Divider style={styles.divider} />

          {/* Clear All Data */}
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.custom.statusDangerBg },
                ]}
              >
                <MaterialCommunityIcons
                  name="delete-forever-outline"
                  size={20}
                  color={theme.custom.statusDanger}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('settings.clearAllData')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('settings.clearAllDataDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleClearData}
              disabled={loadingData || clearingData}
              activeOpacity={0.85}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.statusDanger },
                (loadingData || clearingData) && styles.btnDisabled,
              ]}
            >
              <MaterialCommunityIcons name="trash-can-outline" size={18} color="#FFFFFF" />
              <Text style={[styles.pillActionText, { color: '#FFFFFF' }]}>
                {t('settings.clearAllData')}
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* ── Section 4: Notifications & Reminders ── */}
        <SettingsGroupLabel label={t('settings.sectionNotifications')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <PermissionRow
              icon="bell-outline"
              label={t('settings.notificationPermission')}
              status={permStatus}
              statusLabel={
                permStatus === 'granted'
                  ? t('settings.permissionGranted')
                  : permStatus === 'denied'
                  ? t('settings.permissionDenied')
                  : t('settings.permissionUndetermined')
              }
              theme={theme}
            />
            {permStatus !== 'granted' && (
              <TouchableOpacity
                onPress={handleRequestPermission}
                activeOpacity={0.85}
                style={[
                  styles.pillActionBtn,
                  { backgroundColor: theme.colors.primary, marginTop: Spacing.md },
                ]}
              >
                <MaterialCommunityIcons name="bell-check-outline" size={18} color="#FFFFFF" />
                <Text style={[styles.pillActionText, { color: '#FFFFFF' }]}>
                  {t('reminders.permissionEnable')}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <Divider style={styles.divider} />

          {/* Test Notification */}
          <View style={styles.cardInnerPad}>
            <View style={styles.inlineIconTitle}>
              <View
                style={[
                  styles.squareIcon36,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="timer-outline"
                  size={18}
                  color={theme.colors.primary}
                />
              </View>
              <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                {t('settings.testNotification')}
              </Text>
            </View>
            <View style={[styles.twoBtnRow, { marginTop: Spacing.md }]}>
              <TouchableOpacity
                onPress={() => handleTestNotification(10)}
                disabled={schedulingTest}
                activeOpacity={0.8}
                style={[
                  styles.pillActionBtn,
                  { backgroundColor: theme.custom.surfaceVariant, flex: 1 },
                ]}
              >
                <MaterialCommunityIcons
                  name="bell-ring-outline"
                  size={17}
                  color={theme.colors.onSurface}
                />
                <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                  {t('settings.sendNow')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleTestNotification(60)}
                disabled={schedulingTest}
                activeOpacity={0.8}
                style={[
                  styles.pillActionBtn,
                  { backgroundColor: theme.custom.surfaceVariant, flex: 1 },
                ]}
              >
                <MaterialCommunityIcons
                  name="timer-sand"
                  size={17}
                  color={theme.colors.onSurface}
                />
                <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                  {t('settings.inOneMin')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <Divider style={styles.divider} />

          {/* Android Battery Optimisation Guide */}
          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon36,
                  { backgroundColor: theme.custom.statusWarningBg },
                ]}
              >
                <MaterialCommunityIcons
                  name="battery-charging-wireless"
                  size={18}
                  color={theme.custom.statusWarning}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                  {t('settings.batteryGuide')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('settings.batteryGuideDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => setBatteryHelpVisible(true)}
              activeOpacity={0.8}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant },
              ]}
            >
              <MaterialCommunityIcons
                name="information-outline"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {t('settings.selectDeviceGuide')}
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* ── Section 5: Appearance ── */}
        <SettingsGroupLabel label={t('settings.sectionAppearance')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <View style={[styles.inlineIconTitle, { marginBottom: Spacing.sm }]}>
              <View
                style={[
                  styles.squareIcon36,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="contrast-circle"
                  size={18}
                  color={theme.colors.primary}
                />
              </View>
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
                { value: 'light', label: t('settings.themeLight') },
                { value: 'dark', label: t('settings.themeDark') },
              ].map((opt, idx) => (
                <React.Fragment key={opt.value}>
                  {idx > 0 && <Divider style={styles.rowDividerCompact} />}
                  <RadioButton.Item
                    value={opt.value}
                    label={opt.label}
                    style={styles.radioItem}
                    labelStyle={{
                      color: theme.colors.onSurface,
                      fontFamily: FontFamily.semiBold,
                      fontSize: 13,
                    }}
                  />
                </React.Fragment>
              ))}
            </RadioButton.Group>
          </View>
        </Card>

        {/* ── Section 6: Notification Defaults ── */}
        <SettingsGroupLabel label={t('preferences.sectionNotificationDefaults')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <Text style={[styles.rowTitle, { color: theme.colors.onSurface, marginBottom: Spacing.md }]}>
              {t('preferences.defaultTime')}
            </Text>
            <View style={styles.fourColGrid}>
              {['08:00', '09:00', '10:00', '18:00'].map((tm) => {
                const selected = defaultNotificationTime === tm;
                return (
                  <TouchableOpacity
                    key={tm}
                    onPress={() => setDefaultNotificationTime(tm)}
                    activeOpacity={0.8}
                    style={[
                      styles.gridChip,
                      {
                        backgroundColor: selected
                          ? theme.colors.primaryContainer
                          : theme.custom.surfaceVariant,
                      },
                    ]}
                  >
                    {selected && (
                      <MaterialCommunityIcons
                        name="check"
                        size={14}
                        color={theme.colors.primary}
                      />
                    )}
                    <Text
                      style={[
                        styles.gridChipText,
                        {
                          color: selected
                            ? theme.colors.primary
                            : theme.custom.textSecondary,
                        },
                      ]}
                    >
                      {tm}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.cardInnerPad}>
            <Text style={[styles.rowTitle, { color: theme.colors.onSurface, marginBottom: Spacing.md }]}>
              {t('preferences.defaultOffsets')}
            </Text>
            <View style={styles.twoColGrid}>
              {[60, 30, 14, 7, 3, 1].map((days) => {
                const active = defaultAlertOffsets.includes(days);
                return (
                  <TouchableOpacity
                    key={days}
                    onPress={() => {
                      const next = active
                        ? defaultAlertOffsets.filter((d) => d !== days)
                        : [...defaultAlertOffsets, days].sort((a, b) => b - a);
                      if (next.length > 0) setDefaultAlertOffsets(next);
                    }}
                    activeOpacity={0.8}
                    style={[
                      styles.twoColChip,
                      {
                        backgroundColor: active
                          ? theme.colors.primaryContainer
                          : theme.custom.surfaceVariant,
                      },
                    ]}
                  >
                    {active && (
                      <MaterialCommunityIcons
                        name="check"
                        size={15}
                        color={theme.colors.primary}
                      />
                    )}
                    <Text
                      style={[
                        styles.gridChipText,
                        {
                          color: active
                            ? theme.colors.primary
                            : theme.custom.textSecondary,
                        },
                      ]}
                    >
                      {t('reminders.offsetDays', { count: days })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </Card>

        {/* ── Section 7: Language ── */}
        <SettingsGroupLabel label={t('preferences.sectionLanguage')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <RadioButton.Group
              onValueChange={(val) => setLanguage(val as 'en' | 'ta')}
              value={language}
            >
              <RadioButton.Item
                value="en"
                label={t('preferences.english')}
                style={styles.radioItem}
                labelStyle={{
                  color: theme.colors.onSurface,
                  fontFamily: FontFamily.semiBold,
                  fontSize: 13,
                }}
              />
              <Divider style={styles.rowDividerCompact} />
              <RadioButton.Item
                value="ta"
                label={t('preferences.tamil')}
                style={styles.radioItem}
                labelStyle={{
                  color: theme.colors.onSurface,
                  fontFamily: FontFamily.semiBold,
                  fontSize: 13,
                }}
              />
            </RadioButton.Group>
          </View>
        </Card>

        {/* ── Section 8: About ── */}
        <SettingsGroupLabel label={t('settings.sectionAbout')} theme={theme} />
        <Card elevated style={styles.sectionCard}>
          <View style={styles.cardInnerPad}>
            <View style={[styles.featureRow, { marginBottom: 0 }]}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="shield-lock-outline"
                  size={20}
                  color={theme.colors.primary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('settings.about')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('settings.aboutDesc')}
                </Text>
              </View>
            </View>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.custom.surfaceVariant },
                ]}
              >
                <MaterialCommunityIcons
                  name="hand-wave-outline"
                  size={20}
                  color={theme.custom.textSecondary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('preferences.replayOnboarding')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('preferences.replayOnboardingDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => setHasCompletedOnboarding(false)}
              activeOpacity={0.8}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant },
              ]}
            >
              <MaterialCommunityIcons
                name="play-circle-outline"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {t('preferences.replayOnboarding')}
              </Text>
            </TouchableOpacity>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.cardInnerPad}>
            <View style={styles.featureRow}>
              <View
                style={[
                  styles.squareIcon40,
                  { backgroundColor: theme.colors.primaryContainer },
                ]}
              >
                <MaterialCommunityIcons
                  name="file-document-check-outline"
                  size={20}
                  color={theme.colors.primary}
                />
              </View>
              <View style={styles.featureTextCol}>
                <Text style={[styles.cardTitle, { color: theme.colors.onSurface }]}>
                  {t('settings.privacyPolicy')}
                </Text>
                <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                  {t('settings.privacyPolicyDesc')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={async () => {
                try {
                  await Linking.openURL(APP_CONFIG.privacyPolicyUrl);
                } catch {
                  showSnack(t('errors.unknown'), true);
                }
              }}
              activeOpacity={0.8}
              accessibilityRole="link"
              accessibilityLabel={t('settings.privacyPolicy')}
              style={[
                styles.pillActionBtn,
                { backgroundColor: theme.custom.surfaceVariant },
              ]}
            >
              <MaterialCommunityIcons
                name="open-in-new"
                size={18}
                color={theme.colors.onSurface}
              />
              <Text style={[styles.pillActionText, { color: theme.colors.onSurface }]}>
                {t('settings.openPrivacyPolicy')}
              </Text>
            </TouchableOpacity>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.versionRow}>
            <View style={styles.inlineIconTitle}>
              <View
                style={[
                  styles.squareIcon36,
                  { backgroundColor: theme.custom.surfaceVariant },
                ]}
              >
                <MaterialCommunityIcons
                  name="information-outline"
                  size={18}
                  color={theme.custom.textSecondary}
                />
              </View>
              <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                {t('settings.appVersion')}
              </Text>
            </View>
            <Text style={[styles.versionText, { color: theme.custom.textSecondary }]}>
              {APP_CONFIG.version}
            </Text>
          </View>
        </Card>
      </ScrollView>

      <Snackbar
        visible={snack.visible}
        onDismiss={() => setSnack((s) => ({ ...s, visible: false }))}
        duration={3000}
        wrapperStyle={{ bottom: 96, zIndex: 100 }}
        style={{
          backgroundColor: snack.isError ? theme.colors.error : '#0F172A',
          borderRadius: 12,
        }}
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

      {/* Export Backup Options Modal (Stage B) */}
      <Modal
        visible={exportModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!exporting) setExportModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.deleteModal, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.deleteTitle, { color: theme.colors.onSurface }]}>
              {t('backup.exportOptionsTitle')}
            </Text>

            {exporting ? (
              <View style={{ alignItems: 'center', paddingVertical: Spacing.md, gap: Spacing.md }}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={[styles.rowTitle, { color: theme.colors.onSurface, textAlign: 'center' }]}>
                  {exportProgressLabel || t('common.loading')}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.switchRowCompact}>
                  <View style={{ flex: 1, marginRight: Spacing.sm }}>
                    <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                      {t('backup.protectWithPassphrase')}
                    </Text>
                    <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                      {t('backup.protectWithPassphraseDesc')}
                    </Text>
                  </View>
                  <Switch
                    value={protectWithPassphrase}
                    onValueChange={setProtectWithPassphrase}
                    color={theme.colors.primary}
                  />
                </View>

                {protectWithPassphrase ? (
                  <>
                    <AppTextField
                      label={t('backup.passphraseLabel')}
                      value={exportPassphrase}
                      onChangeText={setExportPassphrase}
                      secureTextEntry
                      autoCapitalize="none"
                    />
                    {(() => {
                      const { strength } = evaluatePassphraseStrength(exportPassphrase);
                      const strengthColor =
                        strength === 'strong'
                          ? theme.custom.statusActive
                          : strength === 'fair'
                          ? theme.colors.primary
                          : strength === 'weak'
                          ? theme.custom.statusWarning
                          : theme.colors.error;
                      const strengthKey =
                        strength === 'strong'
                          ? 'backup.passphraseStrengthStrong'
                          : strength === 'fair'
                          ? 'backup.passphraseStrengthFair'
                          : strength === 'weak'
                          ? 'backup.passphraseStrengthWeak'
                          : 'backup.passphraseStrengthTooShort';
                      return (
                        <Text style={[styles.cardDesc, { color: strengthColor }]}>
                          {t(strengthKey)}
                        </Text>
                      );
                    })()}
                    <AppTextField
                      label={t('backup.confirmPassphraseLabel')}
                      value={exportConfirmPassphrase}
                      onChangeText={setExportConfirmPassphrase}
                      secureTextEntry
                      autoCapitalize="none"
                    />
                    {exportConfirmPassphrase.length > 0 &&
                      exportPassphrase !== exportConfirmPassphrase && (
                        <Text style={[styles.cardDesc, { color: theme.colors.error }]}>
                          {t('backup.passphraseMismatch')}
                        </Text>
                      )}
                    <Text style={[styles.typeHint, { color: theme.custom.statusWarning }]}>
                      {t('backup.forgotPassphraseWarning')}
                    </Text>
                  </>
                ) : (
                  <Text style={[styles.typeHint, { color: theme.custom.statusWarning }]}>
                    {t('backup.unprotectedWarning')}
                  </Text>
                )}

                <View style={styles.deleteBtnRow}>
                  <AppButton
                    label={t('common.cancel')}
                    variant="outline"
                    onPress={() => {
                      setExportPassphrase('');
                      setExportConfirmPassphrase('');
                      setExportModalVisible(false);
                    }}
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    label={t('backup.exportNow')}
                    variant="primary"
                    disabled={
                      protectWithPassphrase &&
                      (!evaluatePassphraseStrength(exportPassphrase).validLength ||
                        exportPassphrase !== exportConfirmPassphrase)
                    }
                    onPress={handleConfirmExport}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Encrypted Backup Passphrase Prompt Modal (Stage B) */}
      <Modal
        visible={Boolean(pendingEncryptedPick)}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!unlocking) void handleCancelPassphrasePrompt();
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.deleteModal, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.deleteTitle, { color: theme.colors.onSurface }]}>
              {t('backup.enterPassphraseTitle')}
            </Text>
            <Text style={[styles.deleteDesc, { color: theme.custom.textSecondary }]}>
              {t('backup.enterPassphraseDesc')}
            </Text>
            <AppTextField
              label={t('backup.passphraseLabel')}
              value={importPassphrase}
              onChangeText={setImportPassphrase}
              secureTextEntry
              autoCapitalize="none"
            />
            {unlockError ? (
              <Text style={[styles.cardDesc, { color: theme.colors.error }]}>
                {unlockError}
              </Text>
            ) : null}
            <View style={styles.deleteBtnRow}>
              <AppButton
                label={t('common.cancel')}
                variant="outline"
                disabled={unlocking}
                onPress={handleCancelPassphrasePrompt}
                style={{ flex: 1 }}
              />
              <AppButton
                label={t('backup.unlockAction')}
                variant="primary"
                loading={unlocking}
                disabled={unlocking || importPassphrase.length === 0}
                onPress={handleUnlockAndContinue}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Edit Display Name Modal (Stage C) */}
      <Modal
        visible={nameModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setNameModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.deleteModal, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.deleteTitle, { color: theme.colors.onSurface }]}>
              {t('profile.editNameTitle')}
            </Text>
            <Text style={[styles.deleteDesc, { color: theme.colors.onSurfaceVariant }]}>
              {t('profile.askNameSubtitle')}
            </Text>
            <AppTextField
              label={t('profile.displayNameLabel')}
              placeholder={t('profile.displayNamePlaceholder')}
              value={draftDisplayName}
              onChangeText={setDraftDisplayName}
              maxLength={MAX_DISPLAY_NAME_LENGTH}
              autoFocus
            />
            <Text
              style={{
                fontSize: 12,
                textAlign: 'right',
                marginTop: 4,
                color:
                  MAX_DISPLAY_NAME_LENGTH - draftDisplayName.length <= 5
                    ? theme.colors.error
                    : theme.custom.textSecondary,
              }}
            >
              {t('profile.charsRemaining', {
                count: Math.max(0, MAX_DISPLAY_NAME_LENGTH - draftDisplayName.length),
              })}
            </Text>
            <View style={styles.deleteBtnRow}>
              <AppButton
                label={t('common.cancel')}
                variant="outline"
                onPress={() => setNameModalVisible(false)}
                style={{ flex: 1 }}
              />
              <AppButton
                label={t('profile.saveName')}
                variant="primary"
                onPress={handleSaveDisplayName}
                style={{ flex: 1 }}
              />
            </View>
            {displayName ? (
              <AppButton
                label={t('profile.clearName')}
                variant="ghost"
                onPress={handleClearDisplayName}
              />
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Backup Import Preview, Progress & Result Modal (Stage A) */}
      <Modal
        visible={Boolean(preparedBackup)}
        animationType="fade"
        transparent
        onRequestClose={handleCloseBackupModal}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.deleteModal, { backgroundColor: theme.colors.surface }]}>
            {importResult ? (
              <>
                <Text style={[styles.deleteTitle, { color: theme.custom.statusActive }]}>
                  {t('backup.resultTitle')}
                </Text>
                <Text style={[styles.deleteDesc, { color: theme.colors.onSurface }]}>
                  {importResult.mode === 'merge'
                    ? t('backup.resultMergeSummary', {
                        added: importResult.summary.added,
                        updated: importResult.summary.updated,
                        skipped: importResult.summary.skipped,
                      })
                    : t('backup.resultReplaceSummary', {
                        assets: importResult.totalAssets,
                        documents: importResult.totalDocuments,
                        reminders: importResult.totalReminders,
                      })}
                </Text>
                <Text style={[styles.deleteDesc, { color: theme.custom.textSecondary }]}>
                  {t('backup.resultNotifications', {
                    count: importResult.notificationsScheduled,
                  })}
                </Text>
                {importResult.mode === 'replace' && importResult.safetyBackupAvailable && (
                  <Text style={[styles.typeHint, { color: theme.colors.primary }]}>
                    {t('backup.safetyCopySaved')}
                  </Text>
                )}
                <View style={styles.deleteBtnRow}>
                  {importResult.mode === 'replace' && importResult.safetyBackupAvailable && (
                    <AppButton
                      label={t('backup.undoReplace')}
                      variant="outline"
                      loading={importing}
                      onPress={handleUndoReplace}
                      style={{ flex: 1 }}
                    />
                  )}
                  <AppButton
                    label={t('common.done')}
                    variant="primary"
                    onPress={handleCloseBackupModal}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : importing && importProgress ? (
              <View style={{ alignItems: 'center', paddingVertical: Spacing.md, gap: Spacing.md }}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={[styles.rowTitle, { color: theme.colors.onSurface, textAlign: 'center' }]}>
                  {importProgress.phase === 'extracting'
                    ? t('backup.progressExtracting', {
                        current: importProgress.current,
                        total: importProgress.total,
                      })
                    : importProgress.phase === 'database'
                    ? t('backup.progressDatabase')
                    : t('backup.progressNotifications', {
                        current: importProgress.current,
                        total: importProgress.total,
                      })}
                </Text>
                <AppButton
                  label={t('common.cancel')}
                  variant="outline"
                  onPress={handleCloseBackupModal}
                />
              </View>
            ) : preparedBackup ? (
              <>
                <Text style={[styles.deleteTitle, { color: theme.colors.onSurface }]}>
                  {t('backup.previewTitle')}
                </Text>
                <Text style={[styles.deleteDesc, { color: theme.colors.onSurface }]}>
                  {t('backup.previewSummary', {
                    assets: preparedBackup.backup.counts.assets,
                    documents: preparedBackup.backup.counts.documents,
                    reminders: preparedBackup.backup.counts.reminders,
                    date: formatIndianDate(preparedBackup.backup.exportedAt.slice(0, 10)),
                  })}
                </Text>
                <Text style={[styles.typeHint, { color: theme.custom.textSecondary }]}>
                  {t('backup.chooseMode')}
                </Text>
                <RadioButton.Group
                  value={importMode}
                  onValueChange={(val) => setImportMode(val as BackupImportMode)}
                >
                  <TouchableOpacity
                    onPress={() => setImportMode('merge')}
                    style={styles.backupModeRow}
                  >
                    <RadioButton value="merge" />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>
                        {t('backup.modeMergeTitle')}
                      </Text>
                      <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                        {t('backup.modeMergeDesc')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setImportMode('replace')}
                    style={styles.backupModeRow}
                  >
                    <RadioButton value="replace" />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowTitle, { color: theme.colors.error }]}>
                        {t('backup.modeReplaceTitle')}
                      </Text>
                      <Text style={[styles.cardDesc, { color: theme.custom.textSecondary }]}>
                        {t('backup.modeReplaceDesc')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </RadioButton.Group>

                {importMode === 'replace' && (
                  <>
                    <Text style={[styles.typeHint, { color: theme.custom.textSecondary }]}>
                      {t('backup.replaceConfirmHint')}
                    </Text>
                    <AppTextField
                      label={t('backup.replaceConfirmWord')}
                      value={replaceConfirmText}
                      onChangeText={setReplaceConfirmText}
                      autoCapitalize="characters"
                    />
                  </>
                )}

                <View style={styles.deleteBtnRow}>
                  <AppButton
                    label={t('common.cancel')}
                    variant="outline"
                    onPress={handleCloseBackupModal}
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    label={t('backup.startImport')}
                    variant={importMode === 'replace' ? 'danger' : 'primary'}
                    disabled={
                      importMode === 'replace' &&
                      replaceConfirmText.trim().toUpperCase() !== 'REPLACE'
                    }
                    onPress={handleStartImport}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}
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
    <Text style={[styles.groupLabel, { color: theme.custom.textSecondary }]}>
      {label}
    </Text>
  );
}

function PermissionRow({
  icon,
  label,
  status,
  statusLabel,
  theme,
}: {
  icon: string;
  label: string;
  status: PermissionStatus;
  statusLabel: string;
  theme: ReturnType<typeof useAppTheme>;
}) {
  const isGranted = status === 'granted';
  return (
    <View style={styles.permRow}>
      <View style={styles.inlineIconTitle}>
        <View
          style={[
            styles.squareIcon36,
            { backgroundColor: theme.colors.primaryContainer },
          ]}
        >
          <MaterialCommunityIcons
            name={icon as any}
            size={18}
            color={theme.colors.primary}
          />
        </View>
        <Text style={[styles.rowTitle, { color: theme.colors.onSurface }]}>{label}</Text>
      </View>
      <View
        style={[
          styles.permBadge,
          {
            backgroundColor: isGranted
              ? theme.custom.statusActiveBg
              : theme.custom.statusWarningBg,
          },
        ]}
      >
        <MaterialCommunityIcons
          name={isGranted ? 'check-circle' : 'alert'}
          size={14}
          color={isGranted ? theme.custom.statusActive : theme.custom.statusWarning}
        />
        <Text
          style={[
            styles.permBadgeText,
            {
              color: isGranted ? theme.custom.statusActive : theme.custom.statusWarning,
            },
          ]}
        >
          {statusLabel}
        </Text>
      </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: Spacing.xl,
    paddingBottom: 112,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
    gap: Spacing.md,
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: FontFamily.extraBold,
    fontSize: 26,
    fontWeight: '800',
    lineHeight: 32,
    letterSpacing: -0.4,
  },
  headerSubtitle: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  headerBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerShadowWrap: {
    borderRadius: Radius.xl,
    marginBottom: Spacing.sm,
    shadowColor: '#1D4ED8',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 5,
  },
  privacyBanner: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  bannerCircle: {
    position: 'absolute',
    right: -28,
    top: -28,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  bannerIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextCol: {
    flex: 1,
    gap: 3,
  },
  bannerTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bannerBody: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
    color: 'rgba(255,255,255,0.94)',
  },
  groupLabel: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: Spacing.xl,
    marginBottom: Spacing.sm,
    marginLeft: 4,
  },
  sectionCard: {
    padding: 0,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  cardInnerPad: {
    padding: Spacing.lg,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  featureTextCol: {
    flex: 1,
    gap: 2,
  },
  circleIcon44: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  squareIcon40: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  squareIcon36: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  cardDesc: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  rowTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 14,
    fontWeight: '700',
  },
  pillActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: Spacing.lg,
    borderRadius: 12,
  },
  pillActionText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  twoBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  divider: {
    marginHorizontal: Spacing.lg,
  },
  rowDivider: {
    marginVertical: Spacing.md,
  },
  rowDividerCompact: {
    marginVertical: 2,
  },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  inlineIconTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  permBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  permBadgeText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.lg,
  },
  timeoutRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  radioItem: {
    paddingVertical: 2,
    paddingHorizontal: 0,
  },
  fourColGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  gridChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    borderRadius: 12,
  },
  twoColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  twoColChip: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  gridChipText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    fontWeight: '700',
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.lg,
  },
  versionText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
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
  backupModeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  switchRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs,
  },
});

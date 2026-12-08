import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, Linking } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { Card } from '../../src/components/common/Card';
import { AppButton } from '../../src/components/common/AppButton';
import { StatusChip } from '../../src/components/common/StatusChip';
import { LoadingSkeleton } from '../../src/components/common/LoadingSkeleton';
import { assetRepository } from '../../src/db/assets';
import { CATEGORY_MAP } from '../../src/constants/categories';
import { formatIndianDate, formatINR, formatIndianPhone } from '../../src/logic/formatting';
import { getWarrantyInfo, getWarrantyRelativeText } from '../../src/logic/warranty';
import { calculateNextOccurrence } from '../../src/logic/reminders';
import { reminderRepository } from '../../src/db/reminders';
import { WarrantySuggestionCard } from '../../src/components/reminders/WarrantySuggestionCard';
import { ReminderCard } from '../../src/components/reminders/ReminderCard';
import { ReminderFormModal } from '../../src/components/reminders/ReminderFormModal';
import { SnoozeModal } from '../../src/components/reminders/SnoozeModal';
import { PermissionDialog } from '../../src/components/reminders/PermissionDialog';
import { generateId } from '../../src/utils/id';
import {
  getNotificationPermissionStatus,
  requestNotificationPermission,
  cancelReminderNotifications,
  rescheduleReminderNotifications,
  scheduleReminderNotifications,
} from '../../src/services/notifications';
import { Radius, Spacing, Typography } from '../../src/theme/tokens';
import { documentRepository } from '../../src/db/documents';
import { warrantyClaimRepository } from '../../src/db/claims';
import { deleteFileFromPrivateStorage, shareDocument, openDocument } from '../../src/services/documents';
import { DocumentPickerModal } from '../../src/components/document/DocumentPickerModal';
import { DocumentViewerModal } from '../../src/components/document/DocumentViewerModal';
import { EditDocumentModal } from '../../src/components/document/EditDocumentModal';
import { DocumentCard } from '../../src/components/document/DocumentCard';
import { MaintenanceSection } from '../../src/components/maintenance/MaintenanceSection';
import { VehicleSection } from '../../src/components/vehicle/VehicleSection';
import type { Asset, Reminder, AssetDocument, DocumentType, WarrantyClaim } from '../../src/types/models';

export default function AssetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();

  const [asset, setAsset] = useState<Asset | null>(null);
  const [claims, setClaims] = useState<WarrantyClaim[]>([]);
  const [loading, setLoading] = useState(true);

  // Reminders & Modals state
  const [skippedSuggestion, setSkippedSuggestion] = useState(false);
  const [formModalVisible, setFormModalVisible] = useState(false);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);
  const [snoozeModalVisible, setSnoozeModalVisible] = useState(false);
  const [snoozeTarget, setSnoozeTarget] = useState<Reminder | null>(null);
  const [permissionDialogVisible, setPermissionDialogVisible] = useState(false);

  // Documents modal state (Stage 5)
  const [docPickerVisible, setDocPickerVisible] = useState(false);
  const [docViewerVisible, setDocViewerVisible] = useState(false);
  const [docViewerIndex, setDocViewerIndex] = useState(0);
  const [docEditVisible, setDocEditVisible] = useState(false);
  const [editingDocument, setEditingDocument] = useState<AssetDocument | null>(null);

  const fetchAsset = useCallback(async () => {
    if (!id) return;
    try {
      const [data, claimList] = await Promise.all([
        assetRepository.getById(id),
        warrantyClaimRepository.getForAsset(id),
      ]);
      setAsset(data);
      setClaims(claimList);
    } catch (e) {
      console.error('Failed to fetch asset:', e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      fetchAsset();
    }, [fetchAsset])
  );

  const handleEdit = () => {
    if (!asset) return;
    router.push({ pathname: '/asset/edit', params: { id: asset.id } } as any);
  };

  const handleDelete = () => {
    if (!asset) return;

    Alert.alert(
      t('assetDetail.deleteTitle'),
      t('assetDetail.deleteMessage', { name: asset.name }),
      [
        { text: t('assetDetail.deleteCancel'), style: 'cancel' },
        {
          text: t('assetDetail.deleteConfirm'),
          style: 'destructive',
          onPress: async () => {
            try {
              await assetRepository.delete(asset.id);
              router.replace('/(tabs)/assets');
            } catch (e) {
              console.error('Failed to delete asset:', e);
              Alert.alert(t('common.error'), t('errors.deleteFailed'));
            }
          },
        },
      ]
    );
  };

  const handleCallCustomerCare = async (phone: string) => {
    const cleanNumber = phone.replace(/[^0-9+]/g, '');
    const url = `tel:${cleanNumber}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert(t('common.error'), t('assetDetail.callFailed'));
      }
    } catch {
      Alert.alert(t('common.error'), t('assetDetail.callFailed'));
    }
  };

  // ── Warranty Reminder Suggestion ──────────────────────────────────────────
  const handleAcceptSuggestion = async () => {
    if (!asset) return;
    const info = getWarrantyInfo(asset);
    if (!info.endDate) return;

    const status = await getNotificationPermissionStatus();
    if (status === 'undetermined') {
      setPermissionDialogVisible(true);
      return;
    }
    await executeAcceptSuggestion(info.endDate);
  };

  const executeAcceptSuggestion = async (endDate: string) => {
    if (!asset) return;
    try {
      const newRem: Reminder = {
        id: generateId(),
        assetId: asset.id,
        title: `${asset.name} - Warranty Expiry`,
        type: 'warrantyExpiry',
        dueDate: endDate,
        alertOffsetsDays: [60, 30, 14, 3],
        repeatFrequency: 'none',
        status: 'upcoming',
        notificationTime: '09:00',
      };
      await reminderRepository.insert(newRem);
      await scheduleReminderNotifications(newRem, asset.name);
      Alert.alert(t('reminders.title'), t('reminders.suggestionAccepted'));
      await fetchAsset();
    } catch (e) {
      console.error('Failed to accept warranty suggestion:', e);
    }
  };

  const handleEditSuggestion = () => {
    if (!asset) return;
    const info = getWarrantyInfo(asset);
    if (!info.endDate) return;

    const template: Reminder = {
      id: generateId(),
      assetId: asset.id,
      title: `${asset.name} - Warranty Expiry`,
      type: 'warrantyExpiry',
      dueDate: info.endDate,
      alertOffsetsDays: [60, 30, 14, 3],
      repeatFrequency: 'none',
      status: 'upcoming',
      notificationTime: '09:00',
    };
    setEditingReminder(template);
    setFormModalVisible(true);
  };

  const handleSkipSuggestion = () => {
    setSkippedSuggestion(true);
  };

  // ── Reminder CRUD for this Asset ──────────────────────────────────────────
  const handleAddCustomReminder = async () => {
    const status = await getNotificationPermissionStatus();
    if (status === 'undetermined') {
      setPermissionDialogVisible(true);
      return;
    }
    setEditingReminder(null);
    setFormModalVisible(true);
  };

  const handleCompleteReminder = async (rem: Reminder) => {
    try {
      const updated: Reminder = { ...rem, status: 'completed' };
      await reminderRepository.update(updated);
      await cancelReminderNotifications(rem.id);

      if (rem.repeatFrequency && rem.repeatFrequency !== 'none') {
        const next = calculateNextOccurrence(rem);
        if (next && asset) {
          const nextRem: Reminder = {
            ...rem,
            id: generateId(),
            dueDate: next.dueDate,
            status: 'upcoming',
            snoozedUntil: undefined,
          };
          await reminderRepository.insert(nextRem);
          await scheduleReminderNotifications(nextRem, asset.name);
          Alert.alert(
            t('reminders.completed'),
            t('reminders.recurringCreatedNotice', { date: next.dueDate })
          );
        }
      }
      await fetchAsset();
    } catch (e) {
      console.error('Failed to complete reminder:', e);
    }
  };

  const handleOpenSnooze = (rem: Reminder) => {
    setSnoozeTarget(rem);
    setSnoozeModalVisible(true);
  };

  const handleConfirmSnooze = async (rem: Reminder, snoozeDate: string) => {
    try {
      const updated: Reminder = { ...rem, status: 'snoozed', snoozedUntil: snoozeDate };
      await reminderRepository.update(updated);
      await cancelReminderNotifications(rem.id);
      await fetchAsset();
    } catch (e) {
      console.error('Failed to snooze reminder:', e);
    }
  };

  const handleRescheduleReminder = (rem: Reminder) => {
    setEditingReminder(rem);
    setFormModalVisible(true);
  };

  const handleEditReminder = (rem: Reminder) => {
    setEditingReminder(rem);
    setFormModalVisible(true);
  };

  const handleDeleteReminder = (rem: Reminder) => {
    Alert.alert(
      t('reminders.deleteConfirmTitle'),
      t('reminders.deleteConfirmMessage', { title: rem.title }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              await reminderRepository.delete(rem.id);
              await cancelReminderNotifications(rem.id);
              await fetchAsset();
            } catch (e) {
              console.error('Failed to delete reminder:', e);
            }
          },
        },
      ]
    );
  };

  const handleSaveReminder = async (saved: Reminder) => {
    if (!asset) return;
    const exists = (asset.reminders || []).some((r) => r.id === saved.id);
    if (exists) {
      await reminderRepository.update(saved);
    } else {
      await reminderRepository.insert(saved);
    }
    await rescheduleReminderNotifications(saved, asset.name);
    await fetchAsset();
  };

  // ── Documents Management (Stage 5) ────────────────────────────────────────
  const handleAddDocuments = async (newDocs: AssetDocument[]) => {
    if (!asset) return;
    try {
      for (const doc of newDocs) {
        await documentRepository.insert({ ...doc, assetId: asset.id });
      }
      await fetchAsset();
    } catch (e) {
      console.error('Failed to add documents:', e);
      Alert.alert(t('common.error'), t('errors.saveFailed'));
    }
  };

  const handleOpenDocViewer = (index: number) => {
    setDocViewerIndex(index);
    setDocViewerVisible(true);
  };

  const handleOpenDocEdit = (doc: AssetDocument) => {
    setEditingDocument(doc);
    setDocEditVisible(true);
  };

  const handleSaveEditedDocument = async (
    docId: string,
    updates: { title?: string; type?: DocumentType }
  ) => {
    try {
      await documentRepository.update(docId, updates);
      await fetchAsset();
    } catch (e) {
      console.error('Failed to update document:', e);
      Alert.alert(t('common.error'), t('errors.saveFailed'));
    }
  };

  const handleDeleteDocument = (doc: AssetDocument) => {
    const docName = doc.title || t(`documents.types.${doc.type}`);
    Alert.alert(
      t('documents.deleteConfirmTitle'),
      t('documents.deleteConfirmMessage', { name: docName }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              await documentRepository.delete(doc.id);
              await deleteFileFromPrivateStorage(doc.fileUri);
              if (docViewerVisible && (asset?.documents?.length ?? 0) <= 1) {
                setDocViewerVisible(false);
              }
              await fetchAsset();
            } catch (e) {
              console.error('Failed to delete document:', e);
              Alert.alert(t('common.error'), t('errors.deleteFailed'));
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: theme.colors.background }]}
        edges={['top']}
      >
        <LoadingSkeleton variant="detail" />
      </SafeAreaView>
    );
  }

  if (!asset) {
    return (
      <SafeAreaView
        style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}
      >
        <Text style={[styles.notFound, { color: theme.custom.textSecondary }]}>
          {t('errors.loadFailed')}
        </Text>
        <AppButton
          label={t('common.back')}
          onPress={() => router.back()}
          style={{ marginTop: Spacing.md }}
        />
      </SafeAreaView>
    );
  }

  const categoryMeta = CATEGORY_MAP[asset.category];
  const categoryLabel = categoryMeta ? t(categoryMeta.labelKey) : asset.category;
  const iconName = (categoryMeta?.icon || 'package-variant') as any;

  // Warranty calculations (Stage 2)
  const warrantyInfo = getWarrantyInfo(asset);
  const relativeWarrantyText = getWarrantyRelativeText(warrantyInfo);

  // Warranty Reminder suggestion (Stage 3)
  const hasWarrantyExpiryReminder = (asset.reminders || []).some(
    (r) => r.type === 'warrantyExpiry'
  );
  const showWarrantySuggestion =
    !skippedSuggestion &&
    !hasWarrantyExpiryReminder &&
    Boolean(warrantyInfo.endDate) &&
    !warrantyInfo.needsConfirmation;
  const hasAnyWarrantyData = Boolean(
    asset.warrantyProvider ||
      asset.warrantyStartDate ||
      asset.warrantyEndDate ||
      asset.warrantyDurationMonths ||
      asset.customerCareNumber ||
      asset.coverageDetails ||
      asset.exclusions ||
      asset.claimInstructions
  );

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      {/* Top Header */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[
            styles.circleNavBtn,
            { backgroundColor: theme.colors.surface },
          ]}
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={20}
            color={theme.colors.onSurface}
          />
        </TouchableOpacity>
        <Text style={[styles.topTitle, { color: theme.colors.onSurface }]} numberOfLines={1}>
          {asset.name}
        </Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={handleEdit}
            style={[
              styles.circleNavBtn,
              { backgroundColor: theme.colors.surface },
            ]}
          >
            <MaterialCommunityIcons
              name="pencil-outline"
              size={18}
              color={theme.colors.primary}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleDelete}
            style={[
              styles.circleNavBtn,
              { backgroundColor: theme.custom.statusDangerBg },
            ]}
          >
            <MaterialCommunityIcons
              name="trash-can-outline"
              size={18}
              color={theme.custom.statusDanger}
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Card */}
        <Card elevated style={styles.heroCard}>
          <View style={styles.heroRow}>
            <View
              style={[
                styles.heroIconBox,
                { backgroundColor: theme.colors.primaryContainer },
              ]}
            >
              <MaterialCommunityIcons
                name={iconName}
                size={28}
                color={theme.colors.primary}
              />
            </View>
            <View style={styles.heroTextCol}>
              <View style={styles.heroTopLine}>
                <Text style={[styles.heroName, { color: theme.colors.onSurface }]}>
                  {asset.name}
                </Text>
                <StatusChip status={warrantyInfo.status} compact />
              </View>

              {(asset.brand || asset.modelNumber) && (
                <Text style={[styles.heroBrand, { color: theme.custom.textSecondary }]}>
                  {[asset.brand, asset.modelNumber].filter(Boolean).join(' • ')}
                </Text>
              )}

              <View style={styles.heroBadgeRow}>
                <View
                  style={[
                    styles.heroBadge,
                    { backgroundColor: theme.custom.surfaceVariant },
                  ]}
                >
                  <Text
                    style={[styles.heroBadgeText, { color: theme.custom.textSecondary }]}
                  >
                    {categoryLabel}
                  </Text>
                </View>
                {asset.location && (
                  <View style={styles.heroLocation}>
                    <MaterialCommunityIcons
                      name="map-marker-outline"
                      size={14}
                      color={theme.custom.textSecondary}
                    />
                    <Text
                      style={[styles.heroBadgeText, { color: theme.custom.textSecondary }]}
                    >
                      {asset.location}
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </Card>

        {/* Section 1: Basic Information */}
        <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
          {t('assetDetail.basicInfo')}
        </Text>
        <Card variant="outlined" style={styles.sectionCard}>
          <DetailRow label={t('assetDetail.brand')} value={asset.brand} />
          <DetailRow label={t('assetDetail.modelNumber')} value={asset.modelNumber} />
          <DetailRow label={t('assetDetail.serialNumber')} value={asset.serialNumber} />
          {asset.imeiNumber && (
            <DetailRow label={t('assetDetail.imeiNumber')} value={asset.imeiNumber} />
          )}
          <DetailRow label={t('assetDetail.category')} value={categoryLabel} />
          <DetailRow label={t('assetDetail.location')} value={asset.location} />
          <DetailRow
            label={t('assetDetail.purchaseDate')}
            value={asset.purchaseDate ? formatIndianDate(asset.purchaseDate) : undefined}
          />
          <DetailRow
            label={t('assetDetail.purchasePrice')}
            value={asset.purchasePrice ? formatINR(asset.purchasePrice) : undefined}
          />
          <DetailRow label={t('assetDetail.seller')} value={asset.seller} />
          <DetailRow label={t('assetDetail.invoiceNumber')} value={asset.invoiceNumber} />
          {asset.notes && (
            <View style={styles.notesContainer}>
              <Text style={[styles.detailLabel, { color: theme.custom.textSecondary }]}>
                {t('assetDetail.notes')}
              </Text>
              <Text style={[styles.notesValue, { color: theme.colors.onSurface }]}>
                {asset.notes}
              </Text>
            </View>
          )}
        </Card>

        {/* Section 2: Warranty (Stage 2) */}
        <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
          {t('assetDetail.warrantySection')}
        </Text>

        {!hasAnyWarrantyData ? (
          <Card variant="outlined" style={styles.noWarrantyCard}>
            <MaterialCommunityIcons
              name="shield-off-outline"
              size={28}
              color={theme.custom.textSecondary}
              style={{ marginRight: Spacing.md }}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.noWarrantyTitle, { color: theme.colors.onSurface }]}>
                {t('assetDetail.noWarrantyDetails')}
              </Text>
            </View>
          </Card>
        ) : (
          <View>
            {/* Warranty Status Banner */}
            <Card elevated style={styles.warrantyBannerCard}>
              <View style={styles.warrantyBannerHeader}>
                <View style={styles.warrantyStatusRow}>
                  <StatusChip status={warrantyInfo.status} />
                  <Text style={[styles.warrantyRelativeText, { color: theme.colors.onSurface }]}>
                    {relativeWarrantyText}
                  </Text>
                </View>

                {warrantyInfo.endDate && (
                  <View style={styles.expiryBox}>
                    <Text style={[styles.expiryLabel, { color: theme.custom.textSecondary }]}>
                      {t('assetDetail.warrantyEndDate')}
                    </Text>
                    <Text style={[styles.expiryValue, { color: theme.colors.primary }]}>
                      {formatIndianDate(warrantyInfo.endDate)}
                    </Text>
                  </View>
                )}
              </View>

              {/* Needs confirmation alert */}
              {warrantyInfo.needsConfirmation && (
                <View
                  style={[
                    styles.needsConfirmBanner,
                    {
                      backgroundColor: theme.custom.statusWarningBg,
                      borderColor: theme.custom.statusWarning,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="alert-circle-outline"
                    size={20}
                    color={theme.custom.statusWarning}
                    style={{ marginRight: Spacing.xs }}
                  />
                  <Text style={[styles.needsConfirmText, { color: theme.custom.statusWarning }]}>
                    {t('assetDetail.needsConfirmationPrompt')}
                  </Text>
                </View>
              )}
            </Card>

            {/* Detailed Warranty Fields */}
            <Card variant="outlined" style={styles.sectionCard}>
              <DetailRow
                label={t('assetDetail.warrantyProvider')}
                value={asset.warrantyProvider}
              />
              <DetailRow
                label={t('assetDetail.warrantyStartDate')}
                value={
                  asset.warrantyStartDate
                    ? formatIndianDate(asset.warrantyStartDate)
                    : undefined
                }
              />
              <DetailRow
                label={t('assetDetail.warrantyDuration')}
                value={
                  asset.warrantyDurationMonths
                    ? t('assetDetail.warrantyMonths', { count: asset.warrantyDurationMonths })
                    : undefined
                }
              />
              <DetailRow
                label={t('assetDetail.warrantyEndDate')}
                value={
                  warrantyInfo.endDate
                    ? formatIndianDate(warrantyInfo.endDate)
                    : undefined
                }
              />

              {/* Customer Care with Tap-to-Call */}
              {asset.customerCareNumber && (
                <View style={[styles.rowContainer, { borderBottomColor: theme.custom.border }]}>
                  <Text style={[styles.detailLabel, { color: theme.custom.textSecondary }]}>
                    {t('assetDetail.customerCare')}
                  </Text>
                  <View style={styles.phoneActionCol}>
                    <Text style={[styles.phoneText, { color: theme.colors.onSurface }]}>
                      {formatIndianPhone(asset.customerCareNumber)}
                    </Text>
                    <TouchableOpacity
                      onPress={() => handleCallCustomerCare(asset.customerCareNumber!)}
                      style={[
                        styles.callBtn,
                        { backgroundColor: theme.colors.primary },
                      ]}
                      activeOpacity={0.8}
                    >
                      <MaterialCommunityIcons name="phone" size={16} color="#ffffff" />
                      <Text style={styles.callBtnText}>{t('assetDetail.call')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Coverage Details */}
              {asset.coverageDetails && (
                <View style={styles.notesContainer}>
                  <Text style={[styles.detailLabel, { color: theme.custom.textSecondary }]}>
                    {t('assetDetail.coverage')}
                  </Text>
                  <Text style={[styles.notesValue, { color: theme.colors.onSurface }]}>
                    {asset.coverageDetails}
                  </Text>
                </View>
              )}

              {/* Exclusions */}
              {asset.exclusions && (
                <View style={styles.notesContainer}>
                  <Text style={[styles.detailLabel, { color: theme.custom.textSecondary }]}>
                    {t('assetDetail.exclusions')}
                  </Text>
                  <Text style={[styles.notesValue, { color: theme.colors.onSurface }]}>
                    {asset.exclusions}
                  </Text>
                </View>
              )}

              {/* Claim Instructions */}
              {asset.claimInstructions && (
                <View style={styles.notesContainer}>
                  <Text style={[styles.detailLabel, { color: theme.custom.textSecondary }]}>
                    {t('assetDetail.claimInstructions')}
                  </Text>
                  <Text style={[styles.notesValue, { color: theme.colors.onSurface }]}>
                    {asset.claimInstructions}
                  </Text>
                </View>
              )}
            </Card>
          </View>
        )}

        {/* Start Warranty Claim Button & Claim History (Stage 10) */}
        <AppButton
          label={t('claim.startClaim')}
          variant="outline"
          icon="shield-alert-outline"
          onPress={() =>
            router.push({ pathname: '/asset/claim', params: { assetId: asset.id } } as any)
          }
          fullWidth
          style={{ marginTop: Spacing.xs, marginBottom: Spacing.md }}
        />

        {claims.length > 0 && (
          <View style={{ marginBottom: Spacing.md }}>
            <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
              {t('claim.historyHeader')}
            </Text>
            {claims.map((clm) => (
              <Card
                key={clm.id}
                variant="outlined"
                onPress={() =>
                  router.push({
                    pathname: '/asset/claim',
                    params: { assetId: asset.id, claimId: clm.id },
                  } as any)
                }
                style={{ padding: Spacing.md, marginBottom: Spacing.sm }}
              >
                <View style={styles.sectionHeaderRow}>
                  <Text style={{ fontWeight: '700', color: theme.colors.onSurface }}>
                    {formatIndianDate(clm.createdAt.split('T')[0])}
                  </Text>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      borderRadius: Radius.sm,
                      backgroundColor:
                        clm.status === 'resolved'
                          ? '#D1FAE5'
                          : clm.status === 'submitted'
                          ? theme.colors.primaryContainer
                          : theme.custom.surfaceVariant,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color:
                          clm.status === 'resolved'
                            ? theme.custom.statusActive
                            : clm.status === 'submitted'
                            ? theme.colors.primary
                            : theme.custom.textSecondary,
                      }}
                    >
                      {t(`claim.statuses.${clm.status}`)}
                    </Text>
                  </View>
                </View>
                <Text
                  style={{ color: theme.colors.onSurface, marginBottom: 4 }}
                  numberOfLines={2}
                >
                  {clm.issueDescription}
                </Text>
                {clm.notes ? (
                  <Text
                    style={{ color: theme.custom.textSecondary, fontSize: 12, marginBottom: 6 }}
                    numberOfLines={1}
                  >
                    {clm.notes}
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', gap: Spacing.sm, marginTop: 4 }}>
                  {clm.packetUri && (
                    <>
                      <TouchableOpacity
                        onPress={() => openDocument(clm.packetUri!, `${asset.name} Claim Packet`)}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                      >
                        <MaterialCommunityIcons name="file-pdf-box" size={16} color={theme.colors.primary} />
                        <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '600' }}>
                          {t('claim.openPacket')}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => shareDocument(clm.packetUri!, `${asset.name} Claim Packet`)}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                      >
                        <MaterialCommunityIcons name="share-variant-outline" size={16} color={theme.colors.primary} />
                        <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '600' }}>
                          {t('documents.share')}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                  <TouchableOpacity
                    onPress={() => {
                      Alert.alert(t('claim.deleteClaimTitle'), t('claim.deleteClaimMessage'), [
                        { text: t('common.cancel'), style: 'cancel' },
                        {
                          text: t('common.delete'),
                          style: 'destructive',
                          onPress: async () => {
                            await warrantyClaimRepository.delete(clm.id);
                            await fetchAsset();
                          },
                        },
                      ]);
                    }}
                    style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  >
                    <MaterialCommunityIcons name="trash-can-outline" size={16} color={theme.colors.error} />
                  </TouchableOpacity>
                </View>
              </Card>
            ))}
          </View>
        )}

        {/* Warranty Expiry Reminder Suggestion Card (Stage 3) */}
        {showWarrantySuggestion && (
          <WarrantySuggestionCard
            asset={asset}
            expiryDate={warrantyInfo.endDate!}
            onAccept={handleAcceptSuggestion}
            onEdit={handleEditSuggestion}
            onSkip={handleSkipSuggestion}
          />
        )}

        {/* Vehicle Details, Compliance, Odometer & Reminder Suggestions (Stage 9) */}
        <VehicleSection
          asset={asset}
          onRefresh={fetchAsset}
          onEditReminderSuggestion={(template) => {
            setEditingReminder(template);
            setFormModalVisible(true);
          }}
        />

        {/* Section: Reminders & Alerts (Stage 3) */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
            {t('reminders.title')}
          </Text>
          <TouchableOpacity
            onPress={handleAddCustomReminder}
            style={[styles.addReminderHeaderBtn, { backgroundColor: theme.custom.surfaceVariant }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={theme.colors.primary} />
            <Text style={[styles.addReminderHeaderText, { color: theme.colors.primary }]}>
              {t('reminders.addReminder')}
            </Text>
          </TouchableOpacity>
        </View>

        {(asset.reminders || []).length === 0 ? (
          <Card variant="outlined" style={styles.placeholderCard}>
            <MaterialCommunityIcons
              name="bell-outline"
              size={24}
              color={theme.custom.textSecondary}
              style={styles.placeholderIcon}
            />
            <Text style={[styles.placeholderText, { color: theme.custom.textSecondary }]}>
              {t('reminders.emptySubtitle')}
            </Text>
          </Card>
        ) : (
          asset.reminders.map((rem) => (
            <ReminderCard
              key={rem.id}
              reminder={rem}
              onComplete={handleCompleteReminder}
              onSnooze={handleOpenSnooze}
              onReschedule={handleRescheduleReminder}
              onEdit={handleEditReminder}
              onDelete={handleDeleteReminder}
            />
          ))
        )}

        {/* Section 3: Maintenance & Service History (Stage 7) */}
        <MaintenanceSection
          asset={asset}
          onRefresh={fetchAsset}
          onViewDocument={(docId) => {
            const idx = (asset.documents || []).findIndex((d) => d.id === docId);
            if (idx >= 0) {
              handleOpenDocViewer(idx);
            }
          }}
        />

        {/* Section 4: Documents (Stage 5) */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
            {t('documents.title')}
          </Text>
          <TouchableOpacity
            onPress={() => setDocPickerVisible(true)}
            style={[styles.addReminderHeaderBtn, { backgroundColor: theme.custom.surfaceVariant }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={theme.colors.primary} />
            <Text style={[styles.addReminderHeaderText, { color: theme.colors.primary }]}>
              {t('documents.addDocument')}
            </Text>
          </TouchableOpacity>
        </View>

        {(asset.documents || []).length === 0 ? (
          <Card variant="outlined" style={styles.placeholderCard}>
            <MaterialCommunityIcons
              name="file-document-outline"
              size={28}
              color={theme.custom.textSecondary}
              style={styles.placeholderIcon}
            />
            <Text style={[styles.placeholderText, { color: theme.custom.textSecondary }]}>
              {t('documents.emptySubtitle')}
            </Text>
          </Card>
        ) : (
          asset.documents.map((doc, idx) => (
            <DocumentCard
              key={doc.id}
              document={doc}
              onPress={() => handleOpenDocViewer(idx)}
              onEdit={() => handleOpenDocEdit(doc)}
              onDelete={() => handleDeleteDocument(doc)}
            />
          ))
        )}
      </ScrollView>

      {/* Reminder Create/Edit Modal */}
      <ReminderFormModal
        visible={formModalVisible}
        initialReminder={editingReminder}
        defaultAssetId={asset.id}
        onSave={handleSaveReminder}
        onDelete={handleDeleteReminder}
        onClose={() => {
          setFormModalVisible(false);
          setEditingReminder(null);
        }}
      />

      {/* Snooze Modal */}
      <SnoozeModal
        visible={snoozeModalVisible}
        reminder={snoozeTarget}
        onSnooze={handleConfirmSnooze}
        onClose={() => {
          setSnoozeModalVisible(false);
          setSnoozeTarget(null);
        }}
      />

      {/* Permission Explanation Dialog */}
      <PermissionDialog
        visible={permissionDialogVisible}
        onEnable={async () => {
          setPermissionDialogVisible(false);
          await requestNotificationPermission();
          if (warrantyInfo.endDate) {
            await executeAcceptSuggestion(warrantyInfo.endDate);
          }
        }}
        onNotNow={() => {
          setPermissionDialogVisible(false);
        }}
      />

      {/* Document Picker Modal (Stage 5) */}
      <DocumentPickerModal
        visible={docPickerVisible}
        assetId={asset.id}
        onDocumentsSelected={handleAddDocuments}
        onClose={() => setDocPickerVisible(false)}
      />

      {/* Document Viewer Modal (Stage 5) */}
      <DocumentViewerModal
        visible={docViewerVisible}
        documents={asset.documents || []}
        initialIndex={docViewerIndex}
        onClose={() => setDocViewerVisible(false)}
        onEdit={(doc) => {
          setDocViewerVisible(false);
          handleOpenDocEdit(doc);
        }}
        onDelete={(doc) => {
          handleDeleteDocument(doc);
        }}
      />

      {/* Edit Document Modal (Stage 5) */}
      <EditDocumentModal
        visible={docEditVisible}
        document={editingDocument}
        onSave={handleSaveEditedDocument}
        onClose={() => {
          setDocEditVisible(false);
          setEditingDocument(null);
        }}
      />
    </SafeAreaView>
  );
}

function DetailRow({ label, value }: { label: string; value?: string | null }) {
  const theme = useAppTheme();
  const { t } = useTranslation();

  return (
    <View style={[styles.rowContainer, { borderBottomColor: theme.custom.border }]}>
      <Text style={[styles.detailLabel, { color: theme.custom.textSecondary }]}>
        {label}
      </Text>
      <Text
        style={[
          styles.detailValue,
          { color: value ? theme.colors.onSurface : theme.custom.textDisabled },
        ]}
      >
        {value || t('assetDetail.notSpecified')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
  },
  circleNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  navBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    flex: 1,
    ...Typography.titleMedium,
    fontWeight: '700',
    marginHorizontal: Spacing.sm,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl * 2,
  },
  heroCard: {
    marginBottom: Spacing.lg,
    padding: Spacing.lg,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroIconBox: {
    width: 64,
    height: 64,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.lg,
  },
  heroTextCol: {
    flex: 1,
  },
  heroTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
    gap: Spacing.xs,
  },
  heroName: {
    ...Typography.titleLarge,
    fontWeight: '700',
    flex: 1,
  },
  heroBrand: {
    ...Typography.bodyMedium,
    marginBottom: 6,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  heroBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  heroBadgeText: {
    ...Typography.labelSmall,
    fontSize: 12,
  },
  heroLocation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  sectionCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  rowContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  detailLabel: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  detailValue: {
    ...Typography.bodyMedium,
    fontWeight: '600',
    flex: 1.2,
    textAlign: 'right',
  },
  phoneActionCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  phoneText: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  callBtnText: {
    color: '#ffffff',
    ...Typography.labelSmall,
    fontWeight: '700',
  },
  notesContainer: {
    paddingTop: Spacing.sm,
  },
  notesValue: {
    ...Typography.bodyMedium,
    marginTop: 4,
    lineHeight: 20,
  },
  noWarrantyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.lg,
    marginBottom: Spacing.md,
  },
  noWarrantyTitle: {
    ...Typography.bodyMedium,
    fontWeight: '500',
  },
  warrantyBannerCard: {
    marginBottom: Spacing.md,
    padding: Spacing.md,
  },
  warrantyBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  warrantyStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  warrantyRelativeText: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  expiryBox: {
    alignItems: 'flex-end',
  },
  expiryLabel: {
    ...Typography.labelSmall,
    fontSize: 11,
  },
  expiryValue: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  needsConfirmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginTop: Spacing.sm,
  },
  needsConfirmText: {
    ...Typography.bodySmall,
    fontWeight: '600',
    flex: 1,
  },
  placeholderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.lg,
    marginBottom: Spacing.md,
  },
  placeholderIcon: {
    marginRight: Spacing.md,
  },
  placeholderText: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
    flex: 1,
  },
  notFound: {
    ...Typography.bodyLarge,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  addReminderHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    gap: 4,
  },
  addReminderHeaderText: {
    ...Typography.bodySmall,
    fontWeight: '700',
  },
});

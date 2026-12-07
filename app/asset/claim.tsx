import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Alert,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Text, Chip, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { Card } from '../../src/components/common/Card';
import { StatusChip } from '../../src/components/common/StatusChip';
import { AppTextField } from '../../src/components/common/AppTextField';
import { AppButton } from '../../src/components/common/AppButton';
import { assetRepository } from '../../src/db/assets';
import { warrantyClaimRepository } from '../../src/db/claims';
import { buildClaimChecklist } from '../../src/logic/warrantyClaim';
import { generateClaimPacketPdf } from '../../src/services/claimPacket';
import {
  saveFileToPrivateStorage,
  requestCameraAccess,
  requestGalleryAccess,
  shareDocument,
  openDocument,
  resolveDocumentUri,
} from '../../src/services/documents';
import { formatIndianDate, formatINR, formatIndianPhone } from '../../src/logic/formatting';
import { generateId } from '../../src/utils/id';
import { Radius, Spacing, Typography } from '../../src/theme/tokens';
import type { Asset, WarrantyClaim, WarrantyClaimStatus } from '../../src/types/models';

const CLAIM_STATUSES: WarrantyClaimStatus[] = ['draft', 'submitted', 'resolved'];

export default function WarrantyClaimScreen() {
  const { assetId, claimId } = useLocalSearchParams<{ assetId: string; claimId?: string }>();
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();

  const [asset, setAsset] = useState<Asset | null>(null);
  const [existingClaim, setExistingClaim] = useState<WarrantyClaim | null>(null);
  const [loading, setLoading] = useState(true);

  const [issueDescription, setIssueDescription] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);
  const [mediaUris, setMediaUris] = useState<string[]>([]);
  const [status, setStatus] = useState<WarrantyClaimStatus>('draft');
  const [notes, setNotes] = useState('');
  const [packetUri, setPacketUri] = useState<string | undefined>(undefined);

  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    async function load() {
      if (!assetId) {
        setLoading(false);
        return;
      }
      try {
        const loadedAsset = await assetRepository.getById(assetId);
        setAsset(loadedAsset);

        if (claimId) {
          const loadedClaim = await warrantyClaimRepository.getById(claimId);
          if (loadedClaim) {
            setExistingClaim(loadedClaim);
            setIssueDescription(loadedClaim.issueDescription);
            setMediaUris(loadedClaim.mediaUris || []);
            setStatus(loadedClaim.status);
            setNotes(loadedClaim.notes || '');
            setPacketUri(loadedClaim.packetUri);
          }
        }
      } catch (e) {
        console.error('Failed to load claim screen:', e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [assetId, claimId]);

  if (loading) {
    return (
      <SafeAreaView
        style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}
      >
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </SafeAreaView>
    );
  }

  if (!asset) {
    return (
      <SafeAreaView
        style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}
      >
        <Text style={{ color: theme.custom.textSecondary }}>{t('errors.loadFailed')}</Text>
      </SafeAreaView>
    );
  }

  const checklist = buildClaimChecklist(asset);

  const handleCallCare = async (phone: string) => {
    const clean = phone.replace(/[^0-9+]/g, '');
    const url = `tel:${clean}`;
    try {
      if (await Linking.canOpenURL(url)) {
        await Linking.openURL(url);
      }
    } catch {}
  };

  const handleTakePhoto = async () => {
    const granted = await requestCameraAccess();
    if (!granted) {
      Alert.alert(t('documents.cameraPermissionTitle'), t('documents.cameraPermissionDesc'));
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.85,
    });
    if (!result.canceled && result.assets?.length) {
      const saved: string[] = [];
      for (const a of result.assets) {
        const ext = a.type === 'video' ? 'mp4' : 'jpg';
        saved.push(await saveFileToPrivateStorage(a.uri, ext));
      }
      setMediaUris((prev) => [...prev, ...saved]);
    }
  };

  const handleChooseMedia = async () => {
    const granted = await requestGalleryAccess();
    if (!granted) {
      Alert.alert(t('documents.storagePermissionTitle'), t('documents.storagePermissionDesc'));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      allowsMultipleSelection: true,
      quality: 0.85,
    });
    if (!result.canceled && result.assets?.length) {
      const saved: string[] = [];
      for (const a of result.assets) {
        const ext = a.type === 'video' ? 'mp4' : 'jpg';
        saved.push(await saveFileToPrivateStorage(a.uri, ext));
      }
      setMediaUris((prev) => [...prev, ...saved]);
    }
  };

  const handleGeneratePacket = async () => {
    if (!issueDescription.trim()) {
      setIssueError(t('claim.issueError'));
      return;
    }
    setIssueError(null);
    setGeneratingPdf(true);
    try {
      const uri = await generateClaimPacketPdf({
        asset,
        checklist,
        issueDescription: issueDescription.trim(),
        mediaUris,
        notes: notes.trim() || undefined,
      });
      setPacketUri(uri);
    } catch (e) {
      console.error('Failed to generate claim packet:', e);
      Alert.alert(t('common.error'), t('errors.unknown'));
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleSaveClaim = async () => {
    if (!issueDescription.trim()) {
      setIssueError(t('claim.issueError'));
      return;
    }
    setIssueError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const claim: WarrantyClaim = {
        id: existingClaim?.id || generateId('clm'),
        assetId: asset.id,
        status,
        issueDescription: issueDescription.trim(),
        mediaUris,
        packetUri,
        notes: notes.trim() || undefined,
        createdAt: existingClaim?.createdAt || now,
        updatedAt: now,
      };
      if (existingClaim) {
        await warrantyClaimRepository.update(claim);
      } else {
        await warrantyClaimRepository.insert(claim);
      }
      Alert.alert(t('claim.title'), t('claim.savedNotice'), [
        { text: t('common.ok'), onPress: () => router.back() },
      ]);
    } catch (e) {
      console.error('Failed to save claim:', e);
      Alert.alert(t('common.error'), t('errors.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const isVideo = (uri: string) => {
    const l = uri.toLowerCase();
    return l.endsWith('.mp4') || l.endsWith('.mov') || l.endsWith('.m4v');
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      {/* Top Bar */}
      <View style={[styles.topBar, { borderBottomColor: theme.custom.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <MaterialCommunityIcons name="arrow-left" size={24} color={theme.colors.onSurface} />
        </TouchableOpacity>
        <Text style={[styles.topTitle, { color: theme.colors.onSurface }]}>
          {t('claim.title')}
        </Text>
        <View style={styles.backBtn} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Expired Warranty Warning (Still Allowed) */}
          {checklist.isExpired && (
            <View
              style={[
                styles.expiredBanner,
                {
                  backgroundColor: theme.dark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7',
                  borderColor: '#F59E0B',
                },
              ]}
            >
              <MaterialCommunityIcons
                name="alert-outline"
                size={22}
                color={theme.dark ? '#FCD34D' : '#92400E'}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.expiredTitle,
                    { color: theme.dark ? '#FCD34D' : '#92400E' },
                  ]}
                >
                  {t('claim.expiredWarningTitle')}
                </Text>
                <Text
                  style={[
                    styles.expiredDesc,
                    { color: theme.dark ? '#FDE68A' : '#92400E' },
                  ]}
                >
                  {t('claim.expiredWarningDesc')}
                </Text>
              </View>
            </View>
          )}

          {/* Missing Items Flags */}
          <Card variant="outlined" style={styles.card}>
            <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
              {t('claim.missingItemsHeader')}
            </Text>
            {checklist.missingFlags.length === 0 ? (
              <View style={styles.readyRow}>
                <MaterialCommunityIcons
                  name="check-circle"
                  size={18}
                  color={theme.custom.statusActive}
                />
                <Text style={[styles.readyText, { color: theme.custom.statusActive }]}>
                  {t('claim.allItemsReady')}
                </Text>
              </View>
            ) : (
              checklist.missingFlags.map((flag) => (
                <View key={flag} style={styles.flagRow}>
                  <MaterialCommunityIcons
                    name="alert-circle-outline"
                    size={17}
                    color={theme.custom.statusWarning}
                  />
                  <Text style={[styles.flagText, { color: theme.colors.onSurface }]}>
                    {t(`claim.missingFlags.${flag}`)}
                  </Text>
                </View>
              ))
            )}
          </Card>

          {/* Claim Readiness Checklist */}
          <Text style={[styles.groupHeader, { color: theme.colors.primary }]}>
            {t('claim.checklistHeader')}
          </Text>
          <Card variant="outlined" style={styles.card}>
            <CheckRow label={t('assetForm.nameLabel')} value={checklist.productName} />
            <CheckRow label={t('assetDetail.modelNumber')} value={checklist.modelNumber} />
            <CheckRow label={t('assetDetail.serialNumber')} value={checklist.serialNumber} />
            <CheckRow
              label={t('assetDetail.purchaseDate')}
              value={checklist.purchaseDate ? formatIndianDate(checklist.purchaseDate) : undefined}
            />
            <View style={[styles.checkRow, { borderBottomColor: theme.custom.border }]}>
              <Text style={[styles.checkLabel, { color: theme.custom.textSecondary }]}>
                {t('assetDetail.warrantyStatusLabel')}
              </Text>
              <StatusChip status={checklist.warrantyStatus} compact />
            </View>
            <CheckRow
              label={t('assetDetail.warrantyEndDate')}
              value={
                checklist.warrantyEndDate
                  ? formatIndianDate(checklist.warrantyEndDate)
                  : undefined
              }
            />
            <CheckRow label={t('assetDetail.seller')} value={checklist.seller} />
            <CheckRow label={t('assetDetail.invoiceNumber')} value={checklist.invoiceNumber} />
            <CheckRow label={t('assetDetail.warrantyProvider')} value={checklist.warrantyProvider} />

            {checklist.customerCareNumber && (
              <View style={[styles.checkRow, { borderBottomColor: theme.custom.border }]}>
                <Text style={[styles.checkLabel, { color: theme.custom.textSecondary }]}>
                  {t('assetDetail.customerCare')}
                </Text>
                <TouchableOpacity
                  onPress={() => handleCallCare(checklist.customerCareNumber!)}
                  style={styles.callPill}
                >
                  <MaterialCommunityIcons name="phone" size={14} color={theme.colors.primary} />
                  <Text style={[styles.callPillText, { color: theme.colors.primary }]}>
                    {formatIndianPhone(checklist.customerCareNumber)}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <CheckRow
              label={t('maintenance.serviceHistoryHeader')}
              value={
                checklist.serviceHistory.length > 0
                  ? `${checklist.serviceHistory.length} (${formatINR(
                      checklist.serviceHistory.reduce((s, e) => s + (e.cost || 0), 0)
                    )})`
                  : '0'
              }
            />
            <CheckRow
              label={t('documents.title')}
              value={String(checklist.attachedDocuments.length)}
              isLast
            />
          </Card>

          {/* Problem & Evidence */}
          <Text style={[styles.groupHeader, { color: theme.colors.primary }]}>
            {t('claim.issueHeader')}
          </Text>
          <View style={styles.fieldWrap}>
            <AppTextField
              label={`${t('claim.issueLabel')} *`}
              value={issueDescription}
              onChangeText={(txt) => {
                setIssueDescription(txt);
                if (txt.trim()) setIssueError(null);
              }}
              placeholder={t('claim.issuePlaceholder')}
              multiline
              numberOfLines={4}
              error={issueError || undefined}
            />
          </View>

          <Text style={[styles.subLabel, { color: theme.custom.textSecondary }]}>
            {t('claim.problemMedia')}
          </Text>
          <View style={styles.mediaButtonsRow}>
            <AppButton
              label={t('claim.takePhoto')}
              variant="outline"
              icon="camera-outline"
              onPress={handleTakePhoto}
              style={styles.halfBtn}
            />
            <AppButton
              label={t('claim.chooseMedia')}
              variant="outline"
              icon="image-multiple-outline"
              onPress={handleChooseMedia}
              style={styles.halfBtn}
            />
          </View>

          {mediaUris.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.mediaStrip}>
              {mediaUris.map((uri, idx) => (
                <View key={idx} style={styles.thumbWrap}>
                  {isVideo(uri) ? (
                    <View
                      style={[
                        styles.videoThumb,
                        { backgroundColor: theme.custom.surfaceVariant },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="play-circle-outline"
                        size={30}
                        color={theme.colors.primary}
                      />
                    </View>
                  ) : (
                    <Image source={{ uri: resolveDocumentUri(uri) }} style={styles.thumb} />
                  )}
                  <TouchableOpacity
                    style={styles.removeThumb}
                    onPress={() => setMediaUris((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <MaterialCommunityIcons name="close-circle" size={18} color="#fff" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}

          {/* Status & Notes */}
          <Text style={[styles.subLabel, { color: theme.custom.textSecondary, marginTop: Spacing.md }]}>
            {t('claim.claimStatus')}
          </Text>
          <View style={styles.statusRow}>
            {CLAIM_STATUSES.map((st) => (
              <Chip
                key={st}
                selected={status === st}
                onPress={() => setStatus(st)}
                style={[
                  styles.statusChip,
                  status === st && { backgroundColor: theme.colors.primaryContainer },
                ]}
                textStyle={status === st ? { color: theme.colors.primary, fontWeight: '700' } : undefined}
              >
                {t(`claim.statuses.${st}`)}
              </Chip>
            ))}
          </View>

          <View style={styles.fieldWrap}>
            <AppTextField
              label={t('claim.claimNotes')}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('claim.claimNotesPlaceholder')}
              multiline
              numberOfLines={2}
            />
          </View>

          {/* PDF Packet Generation & Share */}
          <AppButton
            label={t('claim.generatePdf')}
            variant="secondary"
            icon="file-pdf-box"
            onPress={handleGeneratePacket}
            loading={generatingPdf}
            fullWidth
            style={styles.actionBtn}
          />

          {packetUri && (
            <Card
              variant="outlined"
              style={[
                styles.packetCard,
                { borderColor: theme.custom.statusActive },
              ]}
            >
              <View style={styles.packetHeader}>
                <MaterialCommunityIcons
                  name="file-check-outline"
                  size={22}
                  color={theme.custom.statusActive}
                />
                <Text style={[styles.packetTitle, { color: theme.colors.onSurface }]}>
                  {t('claim.packetReady')}
                </Text>
              </View>
              <View style={styles.mediaButtonsRow}>
                <AppButton
                  label={t('claim.openPacket')}
                  variant="outline"
                  icon="open-in-new"
                  onPress={() => openDocument(packetUri, `${asset.name} Claim Packet`)}
                  style={styles.halfBtn}
                />
                <AppButton
                  label={t('claim.sharePacket')}
                  variant="primary"
                  icon="share-variant-outline"
                  onPress={() => shareDocument(packetUri, `${asset.name} Claim Packet`)}
                  style={styles.halfBtn}
                />
              </View>
            </Card>
          )}

          <AppButton
            label={t('claim.saveClaim')}
            variant="primary"
            icon="content-save-outline"
            onPress={handleSaveClaim}
            loading={saving}
            fullWidth
            style={styles.saveBtn}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function CheckRow({
  label,
  value,
  isLast = false,
}: {
  label: string;
  value?: string | null;
  isLast?: boolean;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.checkRow,
        { borderBottomColor: theme.custom.border },
        isLast && { borderBottomWidth: 0 },
      ]}
    >
      <Text style={[styles.checkLabel, { color: theme.custom.textSecondary }]}>
        {label}
      </Text>
      <Text
        style={[
          styles.checkValue,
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
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    ...Typography.titleMedium,
    fontWeight: '700',
  },
  scroll: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl * 2,
  },
  expiredBanner: {
    flexDirection: 'row',
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  expiredTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  expiredDesc: {
    ...Typography.bodySmall,
    marginTop: 2,
  },
  card: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  sectionTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  readyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  readyText: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  flagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: 3,
  },
  flagText: {
    ...Typography.bodySmall,
    fontWeight: '600',
  },
  groupHeader: {
    ...Typography.titleSmall,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  checkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs + 2,
    borderBottomWidth: 1,
    gap: Spacing.sm,
  },
  checkLabel: {
    ...Typography.bodySmall,
    flex: 1,
  },
  checkValue: {
    ...Typography.bodySmall,
    fontWeight: '600',
    flex: 1.2,
    textAlign: 'right',
  },
  callPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  callPillText: {
    ...Typography.bodySmall,
    fontWeight: '700',
  },
  fieldWrap: {
    marginBottom: Spacing.md,
  },
  subLabel: {
    ...Typography.labelMedium,
    fontWeight: '600',
    marginBottom: Spacing.xs,
  },
  mediaButtonsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  halfBtn: {
    flex: 1,
  },
  mediaStrip: {
    marginBottom: Spacing.sm,
  },
  thumbWrap: {
    width: 76,
    height: 76,
    borderRadius: Radius.md,
    overflow: 'hidden',
    marginRight: Spacing.sm,
    position: 'relative',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  videoThumb: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  removeThumb: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 10,
  },
  statusRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  statusChip: {
    marginRight: 4,
  },
  actionBtn: {
    marginTop: Spacing.xs,
  },
  packetCard: {
    padding: Spacing.md,
    marginTop: Spacing.md,
  },
  packetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  packetTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  saveBtn: {
    marginTop: Spacing.md,
  },
});

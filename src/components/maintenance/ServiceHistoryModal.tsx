import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Modal,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
} from 'react-native';
import { Text, Chip } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { useAppTheme } from '../../hooks/useAppTheme';
import { AppTextField } from '../common/AppTextField';
import { DatePickerField } from '../common/DatePickerField';
import { SimpleDatePickerModal } from '../common/SimpleDatePickerModal';
import { AppButton } from '../common/AppButton';
import { DocumentPickerModal } from '../document/DocumentPickerModal';
import { pickImagesFromGallery, resolveDocumentUri } from '../../services/documents';
import { generateId } from '../../utils/id';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type {
  AssetDocument,
  MaintenanceTask,
  ServiceHistoryEntry,
} from '../../types/models';

interface ServiceHistoryModalProps {
  visible: boolean;
  assetId: string;
  tasks: MaintenanceTask[];
  defaultTaskId?: string;
  onSave: (
    entry: ServiceHistoryEntry,
    attachedInvoice?: AssetDocument
  ) => Promise<void>;
  onClose: () => void;
}

export function ServiceHistoryModal({
  visible,
  assetId,
  tasks,
  defaultTaskId,
  onSave,
  onClose,
}: ServiceHistoryModalProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [selectedTaskId, setSelectedTaskId] = useState<string | undefined>(defaultTaskId);
  const [serviceProvider, setServiceProvider] = useState('');
  const [technicianName, setTechnicianName] = useState('');
  const [costStr, setCostStr] = useState('');
  const [workPerformed, setWorkPerformed] = useState('');
  const [partsReplaced, setPartsReplaced] = useState('');
  const [attachedInvoice, setAttachedInvoice] = useState<AssetDocument | undefined>(undefined);
  const [beforePhotos, setBeforePhotos] = useState<string[]>([]);
  const [afterPhotos, setAfterPhotos] = useState<string[]>([]);

  const [providerError, setProviderError] = useState<string | null>(null);
  const [workError, setWorkError] = useState<string | null>(null);
  const [dateModalVisible, setDateModalVisible] = useState(false);
  const [docPickerVisible, setDocPickerVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setDate(format(new Date(), 'yyyy-MM-dd'));
      setSelectedTaskId(defaultTaskId);
      setServiceProvider('');
      setTechnicianName('');
      setCostStr('');
      const linkedTask = tasks.find((tk) => tk.id === defaultTaskId);
      setWorkPerformed(linkedTask ? linkedTask.title : '');
      setPartsReplaced('');
      setAttachedInvoice(undefined);
      setBeforePhotos([]);
      setAfterPhotos([]);
      setProviderError(null);
      setWorkError(null);
    }
  }, [visible, defaultTaskId, tasks]);

  const handleAddPhotos = async (target: 'before' | 'after') => {
    try {
      const picked = await pickImagesFromGallery(true);
      if (picked.length > 0) {
        const uris = picked.map((p) => p.uri);
        if (target === 'before') {
          setBeforePhotos((prev) => [...prev, ...uris]);
        } else {
          setAfterPhotos((prev) => [...prev, ...uris]);
        }
      }
    } catch {
      // Permission denied or cancelled
    }
  };

  const handleSave = async () => {
    let valid = true;
    if (!serviceProvider.trim()) {
      setProviderError('Enter service provider');
      valid = false;
    }
    if (!workPerformed.trim()) {
      setWorkError('Enter work performed');
      valid = false;
    }
    if (!valid) return;

    const costNum = costStr ? parseFloat(costStr.replace(/[^0-9.]/g, '')) : 0;

    setSaving(true);
    try {
      const entry: ServiceHistoryEntry = {
        id: generateId('srv'),
        assetId,
        taskId: selectedTaskId,
        date,
        serviceProvider: serviceProvider.trim(),
        technicianName: technicianName.trim() || undefined,
        cost: isNaN(costNum) ? 0 : costNum,
        workPerformed: workPerformed.trim(),
        partsReplaced: partsReplaced.trim() || undefined,
        invoiceDocumentId: attachedInvoice?.id,
        beforePhotos,
        afterPhotos,
      };
      await onSave(entry, attachedInvoice);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.colors.onSurface }]}>
              {t('maintenance.addService')}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <MaterialCommunityIcons
                name="close"
                size={24}
                color={theme.custom.textSecondary}
              />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.field}>
              <DatePickerField
                label={`${t('maintenance.serviceDate')} *`}
                value={date}
                onPress={() => setDateModalVisible(true)}
              />
            </View>

            {tasks.length > 0 && (
              <View style={styles.field}>
                <Text style={[styles.subLabel, { color: theme.custom.textSecondary }]}>
                  {t('maintenance.linkedTask')}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                >
                  <Chip
                    selected={!selectedTaskId}
                    onPress={() => setSelectedTaskId(undefined)}
                    style={styles.chip}
                  >
                    {t('maintenance.noLinkedTask')}
                  </Chip>
                  {tasks.map((tk) => (
                    <Chip
                      key={tk.id}
                      selected={selectedTaskId === tk.id}
                      onPress={() => {
                        setSelectedTaskId(tk.id);
                        if (!workPerformed.trim()) {
                          setWorkPerformed(tk.title);
                        }
                      }}
                      style={styles.chip}
                    >
                      {tk.title}
                    </Chip>
                  ))}
                </ScrollView>
              </View>
            )}

            <View style={styles.field}>
              <AppTextField
                label={`${t('maintenance.serviceProvider')} *`}
                value={serviceProvider}
                onChangeText={(val) => {
                  setServiceProvider(val);
                  if (val.trim()) setProviderError(null);
                }}
                placeholder={t('maintenance.serviceProviderPlaceholder')}
                error={providerError || undefined}
              />
            </View>

            <View style={styles.field}>
              <AppTextField
                label={t('maintenance.technicianName')}
                value={technicianName}
                onChangeText={setTechnicianName}
                placeholder={t('maintenance.technicianPlaceholder')}
              />
            </View>

            <View style={styles.field}>
              <AppTextField
                label={t('maintenance.cost')}
                value={costStr}
                onChangeText={setCostStr}
                placeholder="0"
                keyboardType="numeric"
              />
            </View>

            <View style={styles.field}>
              <AppTextField
                label={`${t('maintenance.workPerformed')} *`}
                value={workPerformed}
                onChangeText={(val) => {
                  setWorkPerformed(val);
                  if (val.trim()) setWorkError(null);
                }}
                placeholder={t('maintenance.workPerformedPlaceholder')}
                multiline
                numberOfLines={2}
                error={workError || undefined}
              />
            </View>

            <View style={styles.field}>
              <AppTextField
                label={t('maintenance.partsReplaced')}
                value={partsReplaced}
                onChangeText={setPartsReplaced}
                placeholder={t('maintenance.partsReplacedPlaceholder')}
              />
            </View>

            {/* Invoice Attachment */}
            <View style={styles.field}>
              <Text style={[styles.subLabel, { color: theme.custom.textSecondary }]}>
                {t('maintenance.invoiceAttachment')}
              </Text>
              {attachedInvoice ? (
                <View
                  style={[
                    styles.attachedRow,
                    { backgroundColor: theme.custom.surfaceVariant },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="file-check-outline"
                    size={20}
                    color={theme.colors.primary}
                  />
                  <Text
                    style={[styles.attachedText, { color: theme.colors.onSurface }]}
                    numberOfLines={1}
                  >
                    {attachedInvoice.title || t('documents.types.serviceReceipt')}
                  </Text>
                  <TouchableOpacity onPress={() => setAttachedInvoice(undefined)}>
                    <MaterialCommunityIcons name="close-circle" size={20} color={theme.colors.error} />
                  </TouchableOpacity>
                </View>
              ) : (
                <AppButton
                  label={t('maintenance.attachInvoice')}
                  variant="outline"
                  icon="file-upload-outline"
                  onPress={() => setDocPickerVisible(true)}
                />
              )}
            </View>

            {/* Before Photos */}
            <View style={styles.field}>
              <View style={styles.photoHeader}>
                <Text style={[styles.subLabel, { color: theme.custom.textSecondary }]}>
                  {t('maintenance.beforePhotos')}
                </Text>
                <TouchableOpacity onPress={() => handleAddPhotos('before')}>
                  <Text style={[styles.addPhotoLink, { color: theme.colors.primary }]}>
                    + {t('maintenance.addPhoto')}
                  </Text>
                </TouchableOpacity>
              </View>
              {beforePhotos.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {beforePhotos.map((uri, idx) => (
                    <View key={idx} style={styles.thumbWrap}>
                      <Image source={{ uri: resolveDocumentUri(uri) }} style={styles.thumb} />
                      <TouchableOpacity
                        style={styles.removeThumb}
                        onPress={() =>
                          setBeforePhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <MaterialCommunityIcons name="close-circle" size={18} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>

            {/* After Photos */}
            <View style={styles.field}>
              <View style={styles.photoHeader}>
                <Text style={[styles.subLabel, { color: theme.custom.textSecondary }]}>
                  {t('maintenance.afterPhotos')}
                </Text>
                <TouchableOpacity onPress={() => handleAddPhotos('after')}>
                  <Text style={[styles.addPhotoLink, { color: theme.colors.primary }]}>
                    + {t('maintenance.addPhoto')}
                  </Text>
                </TouchableOpacity>
              </View>
              {afterPhotos.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {afterPhotos.map((uri, idx) => (
                    <View key={idx} style={styles.thumbWrap}>
                      <Image source={{ uri: resolveDocumentUri(uri) }} style={styles.thumb} />
                      <TouchableOpacity
                        style={styles.removeThumb}
                        onPress={() =>
                          setAfterPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <MaterialCommunityIcons name="close-circle" size={18} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>

            <View style={styles.buttons}>
              <AppButton
                label={t('common.cancel')}
                variant="outline"
                onPress={onClose}
                disabled={saving}
                style={styles.btn}
              />
              <AppButton
                label={t('common.save')}
                variant="primary"
                onPress={handleSave}
                loading={saving}
                style={styles.btn}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <SimpleDatePickerModal
        visible={dateModalVisible}
        value={date}
        onConfirm={(iso) => {
          setDate(iso);
          setDateModalVisible(false);
        }}
        onClear={() => setDateModalVisible(false)}
        onDismiss={() => setDateModalVisible(false)}
      />

      <DocumentPickerModal
        visible={docPickerVisible}
        assetId={assetId}
        defaultType="serviceReceipt"
        onDocumentsSelected={(docs) => {
          if (docs.length > 0) {
            setAttachedInvoice(docs[0]);
          }
        }}
        onClose={() => setDocPickerVisible(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.lg,
    maxHeight: '90%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    ...Typography.titleMedium,
    fontWeight: '700',
  },
  field: {
    marginBottom: Spacing.md,
  },
  subLabel: {
    ...Typography.labelMedium,
    marginBottom: Spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  chip: {
    marginRight: 4,
  },
  attachedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radius.md,
    gap: Spacing.sm,
  },
  attachedText: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  photoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  addPhotoLink: {
    ...Typography.labelMedium,
    fontWeight: '700',
  },
  thumbWrap: {
    width: 64,
    height: 64,
    borderRadius: Radius.md,
    overflow: 'hidden',
    marginRight: Spacing.sm,
    position: 'relative',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  removeThumb: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 10,
  },
  buttons: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  btn: {
    flex: 1,
  },
});

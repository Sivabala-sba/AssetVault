import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Modal,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { useAppTheme } from '../../hooks/useAppTheme';
import { AppTextField } from '../common/AppTextField';
import { DatePickerField } from '../common/DatePickerField';
import { SimpleDatePickerModal } from '../common/SimpleDatePickerModal';
import { AppButton } from '../common/AppButton';
import { calculateNextServiceDate } from '../../logic/maintenance';
import { generateId } from '../../utils/id';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type { MaintenanceTask } from '../../types/models';

interface MaintenanceTaskModalProps {
  visible: boolean;
  initialTask?: Partial<MaintenanceTask> | null;
  onSave: (task: MaintenanceTask) => Promise<void>;
  onClose: () => void;
}

export function MaintenanceTaskModal({
  visible,
  initialTask,
  onSave,
  onClose,
}: MaintenanceTaskModalProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const [title, setTitle] = useState('');
  const [freqStr, setFreqStr] = useState('6');
  const [lastDoneDate, setLastDoneDate] = useState<string | undefined>(undefined);
  const [nextDueDate, setNextDueDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [titleError, setTitleError] = useState<string | null>(null);
  const [freqError, setFreqError] = useState<string | null>(null);
  const [lastDateModalVisible, setLastDateModalVisible] = useState(false);
  const [nextDateModalVisible, setNextDateModalVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      const freq = initialTask?.frequencyMonths || 6;
      const last = initialTask?.lastDoneDate;
      const todayIso = format(new Date(), 'yyyy-MM-dd');
      const computedNext =
        initialTask?.nextDueDate ||
        (last ? calculateNextServiceDate(last, freq) : calculateNextServiceDate(todayIso, freq)) ||
        todayIso;

      setTitle(initialTask?.title || '');
      setFreqStr(String(freq));
      setLastDoneDate(last);
      setNextDueDate(computedNext);
      setTitleError(null);
      setFreqError(null);
    }
  }, [visible, initialTask]);

  const handleLastDateChange = (iso?: string) => {
    setLastDoneDate(iso);
    const freq = parseInt(freqStr, 10);
    if (iso && !isNaN(freq) && freq > 0) {
      const next = calculateNextServiceDate(iso, freq);
      if (next) setNextDueDate(next);
    }
  };

  const handleFreqChange = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '');
    setFreqStr(clean);
    setFreqError(null);
    const freq = parseInt(clean, 10);
    if (!isNaN(freq) && freq > 0) {
      const base = lastDoneDate || format(new Date(), 'yyyy-MM-dd');
      const next = calculateNextServiceDate(base, freq);
      if (next) setNextDueDate(next);
    }
  };

  const handleSave = async () => {
    let valid = true;
    if (!title.trim()) {
      setTitleError(t('assetForm.nameError'));
      valid = false;
    }
    const freq = parseInt(freqStr, 10);
    if (isNaN(freq) || freq <= 0) {
      setFreqError('Enter valid months');
      valid = false;
    }
    if (!valid) return;

    setSaving(true);
    try {
      const task: MaintenanceTask = {
        id: initialTask?.id || generateId('mnt'),
        assetId: initialTask?.assetId,
        title: title.trim(),
        frequencyMonths: freq,
        lastDoneDate: lastDoneDate || undefined,
        nextDueDate,
        isSuggestion: initialTask?.isSuggestion ?? false,
        reminderId: initialTask?.reminderId,
      };
      await onSave(task);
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
              {initialTask?.id ? t('maintenance.editTask') : t('maintenance.newTask')}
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
              <AppTextField
                label={`${t('maintenance.taskTitle')} *`}
                value={title}
                onChangeText={(val) => {
                  setTitle(val);
                  if (val.trim()) setTitleError(null);
                }}
                placeholder={t('maintenance.taskTitlePlaceholder')}
                error={titleError || undefined}
              />
            </View>

            <View style={styles.field}>
              <AppTextField
                label={`${t('maintenance.frequencyMonths')} *`}
                value={freqStr}
                onChangeText={handleFreqChange}
                keyboardType="numeric"
                error={freqError || undefined}
              />
            </View>

            <View style={styles.field}>
              <DatePickerField
                label={t('maintenance.lastServiceDate')}
                value={lastDoneDate}
                onPress={() => setLastDateModalVisible(true)}
              />
            </View>

            <View style={styles.field}>
              <DatePickerField
                label={`${t('maintenance.nextServiceDate')} *`}
                value={nextDueDate}
                onPress={() => setNextDateModalVisible(true)}
              />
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
        visible={lastDateModalVisible}
        value={lastDoneDate}
        onConfirm={(iso) => {
          handleLastDateChange(iso);
          setLastDateModalVisible(false);
        }}
        onClear={() => {
          handleLastDateChange(undefined);
          setLastDateModalVisible(false);
        }}
        onDismiss={() => setLastDateModalVisible(false)}
      />

      <SimpleDatePickerModal
        visible={nextDateModalVisible}
        value={nextDueDate}
        onConfirm={(iso) => {
          setNextDueDate(iso);
          setNextDateModalVisible(false);
        }}
        onClear={() => setNextDateModalVisible(false)}
        onDismiss={() => setNextDateModalVisible(false)}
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
    maxHeight: '85%',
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

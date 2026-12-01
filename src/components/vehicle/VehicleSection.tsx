import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { useAppTheme } from '../../hooks/useAppTheme';
import { Card } from '../common/Card';
import { AppTextField } from '../common/AppTextField';
import { AppButton } from '../common/AppButton';
import { DatePickerField } from '../common/DatePickerField';
import { SimpleDatePickerModal } from '../common/SimpleDatePickerModal';
import {
  getComplianceStatus,
  getVehicleReminderSuggestions,
  VehicleReminderSuggestion,
} from '../../logic/vehicle';
import { formatIndianDate } from '../../logic/formatting';
import { assetRepository } from '../../db/assets';
import { reminderRepository } from '../../db/reminders';
import { scheduleReminderNotifications } from '../../services/notifications';
import { generateId } from '../../utils/id';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type { Asset, OdometerReading, Reminder } from '../../types/models';

interface VehicleSectionProps {
  asset: Asset;
  onRefresh: () => Promise<void>;
  onEditReminderSuggestion: (template: Reminder) => void;
}

export function VehicleSection({
  asset,
  onRefresh,
  onEditReminderSuggestion,
}: VehicleSectionProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const [skippedKeys, setSkippedKeys] = useState<string[]>([]);
  const [odoModalVisible, setOdoModalVisible] = useState(false);
  const [odoKm, setOdoKm] = useState('');
  const [odoDate, setOdoDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [odoNotes, setOdoNotes] = useState('');
  const [odoDatePickerVisible, setOdoDatePickerVisible] = useState(false);
  const [savingOdo, setSavingOdo] = useState(false);

  if (asset.category !== 'vehicle') {
    return null;
  }

  const insInfo = getComplianceStatus(asset.insuranceExpiry);
  const pucInfo = getComplianceStatus(asset.pucExpiry);
  const regInfo = getComplianceStatus(asset.registrationExpiry);

  const suggestions = getVehicleReminderSuggestions(asset, skippedKeys);
  const readings = [...(asset.odometerReadings || [])].sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  const renderComplianceBadge = (
    info: ReturnType<typeof getComplianceStatus>
  ) => {
    let bg = theme.custom.surfaceVariant;
    let fg = theme.custom.textSecondary;
    let label = t('vehicle.notSet');

    if (info.status === 'expired') {
      bg = theme.dark ? 'rgba(239, 68, 68, 0.2)' : '#FEE2E2';
      fg = theme.custom.statusDanger;
      label = t('vehicle.expired');
    } else if (info.status === 'expiringSoon') {
      bg = theme.dark ? 'rgba(245, 158, 11, 0.2)' : '#FEF3C7';
      fg = theme.custom.statusWarning;
      label = t('vehicle.expiringInDays', { days: info.daysRemaining ?? 0 });
    } else if (info.status === 'valid') {
      bg = theme.dark ? 'rgba(16, 185, 129, 0.2)' : '#D1FAE5';
      fg = theme.custom.statusActive;
      label = t('vehicle.valid');
    }

    return (
      <View style={[styles.statusBadge, { backgroundColor: bg }]}>
        <Text style={[styles.statusBadgeText, { color: fg }]}>{label}</Text>
      </View>
    );
  };

  const handleAcceptSuggestion = async (sug: VehicleReminderSuggestion) => {
    try {
      const newRem: Reminder = {
        id: generateId('rem'),
        assetId: asset.id,
        title: `${asset.name} - ${sug.title}`,
        type: sug.reminderType,
        dueDate: sug.suggestedDueDate,
        alertOffsetsDays: sug.alertOffsetsDays,
        repeatFrequency: sug.repeatFrequency,
        status: 'upcoming',
        notificationTime: '09:00',
      };
      await reminderRepository.insert(newRem);
      await scheduleReminderNotifications(newRem, asset.name);
      Alert.alert(t('reminders.title'), t('vehicle.reminderCreated'));
      await onRefresh();
    } catch (e) {
      console.error('Failed to create vehicle reminder:', e);
    }
  };

  const handleEditSuggestion = (sug: VehicleReminderSuggestion) => {
    const template: Reminder = {
      id: generateId('rem'),
      assetId: asset.id,
      title: `${asset.name} - ${sug.title}`,
      type: sug.reminderType,
      dueDate: sug.suggestedDueDate,
      alertOffsetsDays: sug.alertOffsetsDays,
      repeatFrequency: sug.repeatFrequency,
      status: 'upcoming',
      notificationTime: '09:00',
    };
    onEditReminderSuggestion(template);
  };

  const handleSkipSuggestion = (sug: VehicleReminderSuggestion) => {
    setSkippedKeys((prev) => [...prev, sug.key]);
  };

  const handleSaveOdometer = async () => {
    const kmNum = parseFloat(odoKm.replace(/[^0-9.]/g, ''));
    if (isNaN(kmNum) || kmNum <= 0) return;

    setSavingOdo(true);
    try {
      const newReading: OdometerReading = {
        id: generateId('odo'),
        date: odoDate,
        readingKm: kmNum,
        notes: odoNotes.trim() || undefined,
      };
      const updatedAsset: Asset = {
        ...asset,
        odometerReadings: [newReading, ...(asset.odometerReadings || [])],
      };
      await assetRepository.update(updatedAsset);
      setOdoKm('');
      setOdoNotes('');
      setOdoModalVisible(false);
      await onRefresh();
    } finally {
      setSavingOdo(false);
    }
  };

  return (
    <View>
      {/* Vehicle Details & Compliance */}
      <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
        {t('vehicle.sectionTitle')}
      </Text>
      <Card variant="outlined" style={styles.card}>
        {asset.registrationNumber && (
          <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
            <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
              {t('vehicle.registrationNumber')}
            </Text>
            <Text style={[styles.value, { color: theme.colors.onSurface }]}>
              {asset.registrationNumber}
            </Text>
          </View>
        )}
        {asset.fuelType && (
          <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
            <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
              {t('vehicle.fuelType')}
            </Text>
            <Text style={[styles.value, { color: theme.colors.onSurface }]}>
              {asset.fuelType}
            </Text>
          </View>
        )}
        {asset.chassisNumber && (
          <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
            <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
              {t('vehicle.chassisNumber')}
            </Text>
            <Text style={[styles.value, { color: theme.colors.onSurface }]}>
              {asset.chassisNumber}
            </Text>
          </View>
        )}
        {asset.engineNumber && (
          <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
            <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
              {t('vehicle.engineNumber')}
            </Text>
            <Text style={[styles.value, { color: theme.colors.onSurface }]}>
              {asset.engineNumber}
            </Text>
          </View>
        )}
        {asset.insuranceProvider && (
          <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
            <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
              {t('vehicle.insuranceProvider')}
            </Text>
            <Text style={[styles.value, { color: theme.colors.onSurface }]}>
              {asset.insuranceProvider}
              {asset.insurancePolicyNumber ? ` (${asset.insurancePolicyNumber})` : ''}
            </Text>
          </View>
        )}

        {/* Insurance Expiry */}
        <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
          <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
            {t('vehicle.insuranceExpiry')}
          </Text>
          <View style={styles.complianceRight}>
            {asset.insuranceExpiry && (
              <Text style={[styles.dateText, { color: theme.colors.onSurface }]}>
                {formatIndianDate(asset.insuranceExpiry)}
              </Text>
            )}
            {renderComplianceBadge(insInfo)}
          </View>
        </View>

        {/* PUC Expiry */}
        <View style={[styles.row, { borderBottomColor: theme.custom.border }]}>
          <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
            {t('vehicle.pucExpiry')}
          </Text>
          <View style={styles.complianceRight}>
            {asset.pucExpiry && (
              <Text style={[styles.dateText, { color: theme.colors.onSurface }]}>
                {formatIndianDate(asset.pucExpiry)}
              </Text>
            )}
            {renderComplianceBadge(pucInfo)}
          </View>
        </View>

        {/* Registration / Fitness Expiry */}
        <View style={[styles.row, { borderBottomWidth: 0 }]}>
          <Text style={[styles.label, { color: theme.custom.textSecondary }]}>
            {t('vehicle.registrationExpiry')}
          </Text>
          <View style={styles.complianceRight}>
            {asset.registrationExpiry && (
              <Text style={[styles.dateText, { color: theme.colors.onSurface }]}>
                {formatIndianDate(asset.registrationExpiry)}
              </Text>
            )}
            {renderComplianceBadge(regInfo)}
          </View>
        </View>
      </Card>

      {/* Odometer Readings */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
          {t('vehicle.odometerReadings')}
        </Text>
        <TouchableOpacity
          onPress={() => setOdoModalVisible(true)}
          style={[styles.addBtn, { backgroundColor: theme.custom.surfaceVariant }]}
        >
          <MaterialCommunityIcons name="plus" size={16} color={theme.colors.primary} />
          <Text style={[styles.addBtnText, { color: theme.colors.primary }]}>
            {t('vehicle.addOdometer')}
          </Text>
        </TouchableOpacity>
      </View>

      <Card variant="outlined" style={styles.card}>
        {readings.length === 0 ? (
          <Text style={[styles.emptyOdo, { color: theme.custom.textSecondary }]}>
            {t('vehicle.noOdometer')}
          </Text>
        ) : (
          readings.slice(0, 5).map((r, idx) => (
            <View
              key={r.id || idx}
              style={[
                styles.row,
                {
                  borderBottomColor: theme.custom.border,
                  borderBottomWidth: idx === Math.min(readings.length, 5) - 1 ? 0 : 1,
                },
              ]}
            >
              <View>
                <Text style={[styles.dateText, { color: theme.colors.onSurface }]}>
                  {formatIndianDate(r.date)}
                </Text>
                {r.notes ? (
                  <Text style={[styles.odoNotes, { color: theme.custom.textSecondary }]}>
                    {r.notes}
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.odoKmText, { color: theme.colors.primary }]}>
                {t('vehicle.odometerKm', {
                  km: r.readingKm.toLocaleString('en-IN'),
                })}
              </Text>
            </View>
          ))
        )}
      </Card>

      {/* Vehicle Reminder Suggestions */}
      {suggestions.length > 0 && (
        <View style={styles.suggestionsBlock}>
          <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
            {t('vehicle.remindersHeader')}
          </Text>
          {suggestions.map((sug) => (
            <Card
              key={sug.key}
              variant="outlined"
              style={[
                styles.suggestionCard,
                {
                  borderColor: theme.colors.primary,
                  backgroundColor: theme.dark ? 'rgba(26, 115, 232, 0.08)' : '#F0F7FF',
                },
              ]}
            >
              <View style={styles.sugTopRow}>
                <Text style={[styles.sugTitle, { color: theme.colors.onSurface }]}>
                  {sug.title}
                </Text>
                <Text style={[styles.sugDate, { color: theme.colors.primary }]}>
                  {formatIndianDate(sug.suggestedDueDate)}
                </Text>
              </View>
              <Text style={[styles.sugDesc, { color: theme.custom.textSecondary }]}>
                {sug.description}
              </Text>
              <View style={styles.sugActions}>
                <AppButton
                  label={t('vehicle.acceptReminder')}
                  variant="primary"
                  onPress={() => handleAcceptSuggestion(sug)}
                  style={styles.sugBtn}
                />
                <AppButton
                  label={t('vehicle.editReminder')}
                  variant="outline"
                  onPress={() => handleEditSuggestion(sug)}
                  style={styles.sugBtn}
                />
                <TouchableOpacity
                  onPress={() => handleSkipSuggestion(sug)}
                  style={styles.skipBtn}
                >
                  <Text style={[styles.skipText, { color: theme.custom.textSecondary }]}>
                    {t('vehicle.skipReminder')}
                  </Text>
                </TouchableOpacity>
              </View>
            </Card>
          ))}
        </View>
      )}

      {/* Add Odometer Reading Modal */}
      <Modal
        visible={odoModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setOdoModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { backgroundColor: theme.colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.onSurface }]}>
                {t('vehicle.addOdometer')}
              </Text>
              <TouchableOpacity onPress={() => setOdoModalVisible(false)}>
                <MaterialCommunityIcons
                  name="close"
                  size={24}
                  color={theme.custom.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <View style={styles.modalField}>
              <AppTextField
                label={`${t('vehicle.currentOdometer')} *`}
                value={odoKm}
                onChangeText={(txt) => setOdoKm(txt.replace(/[^0-9]/g, ''))}
                placeholder="e.g. 15400"
                keyboardType="numeric"
              />
            </View>

            <View style={styles.modalField}>
              <DatePickerField
                label={t('maintenance.serviceDate')}
                value={odoDate}
                onPress={() => setOdoDatePickerVisible(true)}
              />
            </View>

            <View style={styles.modalField}>
              <AppTextField
                label={t('assetDetail.notes')}
                value={odoNotes}
                onChangeText={setOdoNotes}
                placeholder="Optional (e.g. Before highway trip)"
              />
            </View>

            <View style={styles.modalButtons}>
              <AppButton
                label={t('common.cancel')}
                variant="outline"
                onPress={() => setOdoModalVisible(false)}
                style={styles.sugBtn}
              />
              <AppButton
                label={t('common.save')}
                variant="primary"
                onPress={handleSaveOdometer}
                loading={savingOdo}
                style={styles.sugBtn}
              />
            </View>
          </View>
        </KeyboardAvoidingView>

        <SimpleDatePickerModal
          visible={odoDatePickerVisible}
          value={odoDate}
          onConfirm={(iso) => {
            setOdoDate(iso);
            setOdoDatePickerVisible(false);
          }}
          onClear={() => setOdoDatePickerVisible(false)}
          onDismiss={() => setOdoDatePickerVisible(false)}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  sectionTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    gap: 4,
  },
  addBtnText: {
    ...Typography.bodySmall,
    fontWeight: '700',
  },
  card: {
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    gap: Spacing.sm,
  },
  label: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  value: {
    ...Typography.bodyMedium,
    fontWeight: '600',
    textAlign: 'right',
    flex: 1.2,
  },
  complianceRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  dateText: {
    ...Typography.bodySmall,
    fontWeight: '600',
  },
  statusBadge: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyOdo: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
  },
  odoKmText: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  odoNotes: {
    ...Typography.bodySmall,
    fontSize: 11,
  },
  suggestionsBlock: {
    marginTop: Spacing.xs,
  },
  suggestionCard: {
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  sugTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sugTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
    flex: 1,
  },
  sugDate: {
    ...Typography.labelSmall,
    fontWeight: '700',
  },
  sugDesc: {
    ...Typography.bodySmall,
    marginBottom: Spacing.sm,
  },
  sugActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  sugBtn: {
    flex: 1,
  },
  skipBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  skipText: {
    ...Typography.labelMedium,
    fontWeight: '600',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    ...Typography.titleMedium,
    fontWeight: '700',
  },
  modalField: {
    marginBottom: Spacing.md,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
});

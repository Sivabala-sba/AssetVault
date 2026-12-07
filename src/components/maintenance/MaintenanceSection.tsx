import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Image, Alert } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { useAppTheme } from '../../hooks/useAppTheme';
import { Card } from '../common/Card';
import { MaintenanceSuggestionCard } from './MaintenanceSuggestionCard';
import { MaintenanceTaskModal } from './MaintenanceTaskModal';
import { ServiceHistoryModal } from './ServiceHistoryModal';
import {
  getMaintenanceSuggestionsForAsset,
  calculateNextServiceDate,
  calculateTotalMaintenanceSpending,
  applyServiceToTask,
  MaintenanceSuggestion,
} from '../../logic/maintenance';
import { maintenanceRepository, serviceHistoryRepository } from '../../db/maintenance';
import { reminderRepository } from '../../db/reminders';
import { documentRepository } from '../../db/documents';
import { resolveDocumentUri } from '../../services/documents';
import {
  scheduleReminderNotifications,
  rescheduleReminderNotifications,
  cancelReminderNotifications,
} from '../../services/notifications';
import { formatIndianDate, formatINR } from '../../logic/formatting';
import { generateId } from '../../utils/id';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type {
  Asset,
  AssetDocument,
  MaintenanceTask,
  Reminder,
  ServiceHistoryEntry,
} from '../../types/models';

interface MaintenanceSectionProps {
  asset: Asset;
  onRefresh: () => Promise<void>;
  onViewDocument?: (documentId: string) => void;
}

export function MaintenanceSection({
  asset,
  onRefresh,
  onViewDocument,
}: MaintenanceSectionProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const [skippedKeys, setSkippedKeys] = useState<string[]>([]);
  const [taskModalVisible, setTaskModalVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<Partial<MaintenanceTask> | null>(null);
  const [serviceModalVisible, setServiceModalVisible] = useState(false);
  const [serviceTaskId, setServiceTaskId] = useState<string | undefined>(undefined);

  const suggestions = getMaintenanceSuggestionsForAsset(asset, skippedKeys);
  const tasks = asset.maintenanceTasks || [];
  const serviceHistory = asset.serviceHistory || [];
  const totalSpending = calculateTotalMaintenanceSpending(serviceHistory);

  // ── Suggestion Actions ────────────────────────────────────────────────────
  const handleAcceptSuggestion = async (suggestion: MaintenanceSuggestion) => {
    const baseDate = asset.purchaseDate || format(new Date(), 'yyyy-MM-dd');
    const nextDue =
      calculateNextServiceDate(baseDate, suggestion.frequencyMonths) ||
      format(new Date(), 'yyyy-MM-dd');

    const newTask: MaintenanceTask = {
      id: generateId('mnt'),
      assetId: asset.id,
      title: suggestion.title,
      frequencyMonths: suggestion.frequencyMonths,
      lastDoneDate: asset.purchaseDate || undefined,
      nextDueDate: nextDue,
      isSuggestion: true,
    };

    await handleSaveTask(newTask, true);
    Alert.alert(t('maintenance.title'), t('maintenance.taskCreatedWithReminder'));
  };

  const handleEditSuggestion = (suggestion: MaintenanceSuggestion) => {
    const baseDate = asset.purchaseDate || format(new Date(), 'yyyy-MM-dd');
    const nextDue =
      calculateNextServiceDate(baseDate, suggestion.frequencyMonths) ||
      format(new Date(), 'yyyy-MM-dd');

    setEditingTask({
      assetId: asset.id,
      title: suggestion.title,
      frequencyMonths: suggestion.frequencyMonths,
      lastDoneDate: asset.purchaseDate || undefined,
      nextDueDate: nextDue,
      isSuggestion: true,
    });
    setTaskModalVisible(true);
  };

  const handleSkipSuggestion = (suggestion: MaintenanceSuggestion) => {
    setSkippedKeys((prev) => [...prev, suggestion.key]);
  };

  // ── Task CRUD + Linked Reminder ───────────────────────────────────────────
  const handleSaveTask = async (task: MaintenanceTask, forceCreateReminder = false) => {
    const exists = tasks.some((tk) => tk.id === task.id);

    if (exists) {
      await maintenanceRepository.update(task);
      // Update linked reminder if one exists
      if (task.reminderId) {
        const existingRem = (asset.reminders || []).find((r) => r.id === task.reminderId);
        if (existingRem) {
          const updatedRem: Reminder = {
            ...existingRem,
            title: `${asset.name} - ${task.title}`,
            dueDate: task.nextDueDate,
          };
          await reminderRepository.update(updatedRem);
          await rescheduleReminderNotifications(updatedRem, asset.name);
        }
      }
    } else {
      // Create reminder for the newly accepted / created maintenance task
      const reminderId = generateId('rem');
      const newRem: Reminder = {
        id: reminderId,
        assetId: asset.id,
        title: `${asset.name} - ${task.title}`,
        type: 'maintenanceDue',
        dueDate: task.nextDueDate,
        alertOffsetsDays: [14, 3],
        repeatFrequency: task.frequencyMonths === 12 ? 'yearly' : 'none',
        status: 'upcoming',
        notificationTime: '09:00',
      };
      await reminderRepository.insert(newRem);
      await scheduleReminderNotifications(newRem, asset.name);

      await maintenanceRepository.insert({
        ...task,
        assetId: asset.id,
        reminderId,
      });

      if (!forceCreateReminder) {
        Alert.alert(t('maintenance.title'), t('maintenance.taskCreatedWithReminder'));
      }
    }

    await onRefresh();
  };

  const handleDeleteTask = (task: MaintenanceTask) => {
    Alert.alert(
      t('maintenance.deleteTaskTitle'),
      t('maintenance.deleteTaskMessage', { title: task.title }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            await maintenanceRepository.delete(task.id);
            if (task.reminderId) {
              await reminderRepository.delete(task.reminderId);
              await cancelReminderNotifications(task.reminderId);
            }
            await onRefresh();
          },
        },
      ]
    );
  };

  // ── Service History CRUD ──────────────────────────────────────────────────
  const handleSaveService = async (
    entry: ServiceHistoryEntry,
    attachedInvoice?: AssetDocument
  ) => {
    if (attachedInvoice) {
      await documentRepository.insert({
        ...attachedInvoice,
        assetId: asset.id,
        title: attachedInvoice.title || `${entry.serviceProvider} Service Bill`,
      });
    }

    await serviceHistoryRepository.insert({
      ...entry,
      assetId: asset.id,
    });

    // If linked to a maintenance task, update lastDoneDate & nextDueDate + reminder!
    if (entry.taskId) {
      const targetTask = tasks.find((tk) => tk.id === entry.taskId);
      if (targetTask) {
        const updatedTask = applyServiceToTask(targetTask, entry.date);
        await maintenanceRepository.update(updatedTask);

        if (updatedTask.reminderId) {
          const existingRem = (asset.reminders || []).find(
            (r) => r.id === updatedTask.reminderId
          );
          if (existingRem) {
            const updatedRem: Reminder = {
              ...existingRem,
              dueDate: updatedTask.nextDueDate,
              status: 'upcoming',
              snoozedUntil: undefined,
            };
            await reminderRepository.update(updatedRem);
            await rescheduleReminderNotifications(updatedRem, asset.name);
          }
        }

        Alert.alert(t('maintenance.title'), t('maintenance.serviceLoggedUpdatedTask'));
      }
    }

    await onRefresh();
  };

  const handleDeleteService = (entry: ServiceHistoryEntry) => {
    Alert.alert(
      t('maintenance.deleteServiceTitle'),
      t('maintenance.deleteServiceMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            await serviceHistoryRepository.delete(entry.id);
            await onRefresh();
          },
        },
      ]
    );
  };

  return (
    <View>
      {/* Section Header */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: theme.colors.primary }]}>
          {t('maintenance.title')}
        </Text>
        <View style={styles.headerBtnGroup}>
          <TouchableOpacity
            onPress={() => {
              setEditingTask(null);
              setTaskModalVisible(true);
            }}
            style={[styles.headerBtn, { backgroundColor: theme.custom.surfaceVariant }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={theme.colors.primary} />
            <Text style={[styles.headerBtnText, { color: theme.colors.primary }]}>
              {t('maintenance.addTask')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setServiceTaskId(undefined);
              setServiceModalVisible(true);
            }}
            style={[styles.headerBtn, { backgroundColor: theme.colors.primaryContainer }]}
          >
            <MaterialCommunityIcons name="wrench-outline" size={15} color={theme.colors.primary} />
            <Text style={[styles.headerBtnText, { color: theme.colors.primary }]}>
              {t('maintenance.addService')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Total Maintenance Spending Card */}
      <Card variant="outlined" style={styles.spendingCard}>
        <View style={styles.spendingRow}>
          <View>
            <Text style={[styles.spendingLabel, { color: theme.custom.textSecondary }]}>
              {t('maintenance.totalSpending')}
            </Text>
            <Text style={[styles.spendingCount, { color: theme.custom.textSecondary }]}>
              {t('maintenance.serviceCount', { count: serviceHistory.length })}
            </Text>
          </View>
          <Text style={[styles.spendingAmount, { color: theme.colors.onSurface }]}>
            {formatINR(totalSpending)}
          </Text>
        </View>
      </Card>

      {/* Category Maintenance Suggestions */}
      {suggestions.length > 0 && (
        <View style={styles.subSection}>
          <Text style={[styles.subHeader, { color: theme.custom.textSecondary }]}>
            {t('maintenance.suggestionsHeader')}
          </Text>
          {suggestions.map((sug) => (
            <MaintenanceSuggestionCard
              key={sug.key}
              suggestion={sug}
              onAccept={handleAcceptSuggestion}
              onEdit={handleEditSuggestion}
              onSkip={handleSkipSuggestion}
            />
          ))}
        </View>
      )}

      {/* Maintenance Tasks */}
      <Text style={[styles.subHeader, { color: theme.custom.textSecondary }]}>
        {t('maintenance.tasksHeader')}
      </Text>
      {tasks.length === 0 ? (
        <Card variant="outlined" style={styles.emptyCard}>
          <Text style={[styles.emptyText, { color: theme.custom.textSecondary }]}>
            {t('maintenance.emptyTasks')}
          </Text>
        </Card>
      ) : (
        tasks.map((task) => (
          <Card key={task.id} variant="outlined" style={styles.taskCard}>
            <View style={styles.taskTopRow}>
              <Text style={[styles.taskTitle, { color: theme.colors.onSurface }]}>
                {task.title}
              </Text>
              <View style={styles.taskIconActions}>
                <TouchableOpacity
                  onPress={() => {
                    setEditingTask(task);
                    setTaskModalVisible(true);
                  }}
                  style={styles.iconPad}
                >
                  <MaterialCommunityIcons
                    name="pencil-outline"
                    size={18}
                    color={theme.custom.textSecondary}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleDeleteTask(task)}
                  style={styles.iconPad}
                >
                  <MaterialCommunityIcons
                    name="trash-can-outline"
                    size={18}
                    color={theme.colors.error}
                  />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.taskMetaRow}>
              <Text style={[styles.taskMeta, { color: theme.custom.textSecondary }]}>
                {t('maintenance.everyMonths', { count: task.frequencyMonths })}
              </Text>
              <Text style={[styles.taskMeta, { color: theme.custom.textSecondary }]}>
                • {t('maintenance.lastServiceDate')}:{' '}
                {task.lastDoneDate ? formatIndianDate(task.lastDoneDate) : t('maintenance.neverDone')}
              </Text>
            </View>

            <View style={styles.taskBottomRow}>
              <View style={styles.nextDueWrap}>
                <MaterialCommunityIcons name="calendar-clock" size={16} color={theme.colors.primary} />
                <Text style={[styles.nextDueText, { color: theme.colors.primary }]}>
                  {t('maintenance.nextServiceDate')}: {formatIndianDate(task.nextDueDate)}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => {
                  setServiceTaskId(task.id);
                  setServiceModalVisible(true);
                }}
                style={[styles.logBtn, { backgroundColor: theme.colors.primaryContainer }]}
              >
                <Text style={[styles.logBtnText, { color: theme.colors.primary }]}>
                  {t('maintenance.logService')}
                </Text>
              </TouchableOpacity>
            </View>
          </Card>
        ))
      )}

      {/* Service History */}
      <Text style={[styles.subHeader, { color: theme.custom.textSecondary, marginTop: Spacing.sm }]}>
        {t('maintenance.serviceHistoryHeader')}
      </Text>
      {serviceHistory.length === 0 ? (
        <Card variant="outlined" style={styles.emptyCard}>
          <Text style={[styles.emptyText, { color: theme.custom.textSecondary }]}>
            {t('maintenance.emptyHistory')}
          </Text>
        </Card>
      ) : (
        serviceHistory.map((entry) => (
          <Card key={entry.id} variant="outlined" style={styles.serviceCard}>
            <View style={styles.serviceTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.serviceProvider, { color: theme.colors.onSurface }]}>
                  {entry.serviceProvider}
                </Text>
                <Text style={[styles.serviceDate, { color: theme.custom.textSecondary }]}>
                  {formatIndianDate(entry.date)}
                  {entry.technicianName ? ` • ${entry.technicianName}` : ''}
                </Text>
              </View>
              <Text style={[styles.serviceCost, { color: theme.colors.primary }]}>
                {formatINR(entry.cost)}
              </Text>
              <TouchableOpacity
                onPress={() => handleDeleteService(entry)}
                style={styles.iconPad}
              >
                <MaterialCommunityIcons
                  name="trash-can-outline"
                  size={18}
                  color={theme.colors.error}
                />
              </TouchableOpacity>
            </View>

            <Text style={[styles.workText, { color: theme.colors.onSurface }]}>
              {entry.workPerformed}
            </Text>

            {entry.partsReplaced && (
              <Text style={[styles.partsText, { color: theme.custom.textSecondary }]}>
                {t('maintenance.partsReplaced')}: {entry.partsReplaced}
              </Text>
            )}

            {entry.invoiceDocumentId && onViewDocument && (
              <TouchableOpacity
                onPress={() => onViewDocument(entry.invoiceDocumentId!)}
                style={[styles.invoiceLink, { backgroundColor: theme.custom.surfaceVariant }]}
              >
                <MaterialCommunityIcons name="file-document-outline" size={16} color={theme.colors.primary} />
                <Text style={[styles.invoiceLinkText, { color: theme.colors.primary }]}>
                  {t('maintenance.invoiceAttachment')}
                </Text>
              </TouchableOpacity>
            )}

            {((entry.beforePhotos && entry.beforePhotos.length > 0) ||
              (entry.afterPhotos && entry.afterPhotos.length > 0)) && (
              <View style={styles.photosStrip}>
                {entry.beforePhotos?.map((uri, i) => (
                  <View key={`b-${i}`} style={styles.photoItem}>
                    <Image source={{ uri: resolveDocumentUri(uri) }} style={styles.photoThumb} />
                    <Text style={styles.photoTag}>Before</Text>
                  </View>
                ))}
                {entry.afterPhotos?.map((uri, i) => (
                  <View key={`a-${i}`} style={styles.photoItem}>
                    <Image source={{ uri: resolveDocumentUri(uri) }} style={styles.photoThumb} />
                    <Text style={styles.photoTag}>After</Text>
                  </View>
                ))}
              </View>
            )}
          </Card>
        ))
      )}

      {/* Modals */}
      <MaintenanceTaskModal
        visible={taskModalVisible}
        initialTask={editingTask}
        onSave={(task) => handleSaveTask(task)}
        onClose={() => {
          setTaskModalVisible(false);
          setEditingTask(null);
        }}
      />

      <ServiceHistoryModal
        visible={serviceModalVisible}
        assetId={asset.id}
        tasks={tasks}
        defaultTaskId={serviceTaskId}
        onSave={handleSaveService}
        onClose={() => {
          setServiceModalVisible(false);
          setServiceTaskId(undefined);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  sectionTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  headerBtnGroup: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  headerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    gap: 4,
  },
  headerBtnText: {
    ...Typography.bodySmall,
    fontWeight: '700',
  },
  spendingCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  spendingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  spendingLabel: {
    ...Typography.labelMedium,
    fontWeight: '600',
  },
  spendingCount: {
    ...Typography.bodySmall,
    fontSize: 12,
  },
  spendingAmount: {
    ...Typography.titleLarge,
    fontWeight: '700',
  },
  subSection: {
    marginBottom: Spacing.sm,
  },
  subHeader: {
    ...Typography.labelMedium,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  emptyCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  emptyText: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
  },
  taskCard: {
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  taskTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  taskTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
    flex: 1,
  },
  taskIconActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconPad: {
    padding: 4,
  },
  taskMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  taskMeta: {
    ...Typography.bodySmall,
  },
  taskBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  nextDueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  nextDueText: {
    ...Typography.labelMedium,
    fontWeight: '700',
  },
  logBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radius.sm,
  },
  logBtnText: {
    ...Typography.labelSmall,
    fontWeight: '700',
  },
  serviceCard: {
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  serviceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.xs,
    gap: Spacing.xs,
  },
  serviceProvider: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  serviceDate: {
    ...Typography.bodySmall,
  },
  serviceCost: {
    ...Typography.titleSmall,
    fontWeight: '700',
  },
  workText: {
    ...Typography.bodyMedium,
    marginBottom: 4,
  },
  partsText: {
    ...Typography.bodySmall,
    marginBottom: Spacing.xs,
  },
  invoiceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    gap: 4,
    marginTop: 4,
  },
  invoiceLinkText: {
    ...Typography.labelSmall,
    fontWeight: '600',
  },
  photosStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  photoItem: {
    width: 64,
    height: 64,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  photoThumb: {
    width: '100%',
    height: '100%',
  },
  photoTag: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.65)',
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 1,
  },
});

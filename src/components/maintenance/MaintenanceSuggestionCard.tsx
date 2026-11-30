import React from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../hooks/useAppTheme';
import { Card } from '../common/Card';
import { AppButton } from '../common/AppButton';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type { MaintenanceSuggestion } from '../../logic/maintenance';

interface MaintenanceSuggestionCardProps {
  suggestion: MaintenanceSuggestion;
  onAccept: (suggestion: MaintenanceSuggestion) => void;
  onEdit: (suggestion: MaintenanceSuggestion) => void;
  onSkip: (suggestion: MaintenanceSuggestion) => void;
}

export function MaintenanceSuggestionCard({
  suggestion,
  onAccept,
  onEdit,
  onSkip,
}: MaintenanceSuggestionCardProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  return (
    <Card
      variant="outlined"
      style={[
        styles.card,
        {
          borderColor: theme.colors.primary,
          backgroundColor: theme.dark ? 'rgba(26, 115, 232, 0.08)' : '#F0F7FF',
        },
      ]}
    >
      <View style={styles.badgeRow}>
        <View style={[styles.badge, { backgroundColor: theme.custom.surfaceVariant }]}>
          <MaterialCommunityIcons
            name="lightbulb-outline"
            size={13}
            color={theme.colors.primary}
          />
          <Text style={[styles.badgeText, { color: theme.colors.primary }]}>
            {t('maintenance.suggestedBadge')}
          </Text>
        </View>
      </View>

      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: theme.colors.onSurface }]}>
          {suggestion.title}
        </Text>
        <Text style={[styles.freq, { color: theme.colors.primary }]}>
          {t('maintenance.everyMonths', { count: suggestion.frequencyMonths })}
        </Text>
      </View>

      <Text style={[styles.desc, { color: theme.custom.textSecondary }]}>
        {suggestion.description}
      </Text>

      <View style={styles.actionsRow}>
        <AppButton
          label={t('maintenance.accept')}
          variant="primary"
          onPress={() => onAccept(suggestion)}
          style={styles.acceptBtn}
        />
        <AppButton
          label={t('maintenance.edit')}
          variant="outline"
          onPress={() => onEdit(suggestion)}
          style={styles.editBtn}
        />
        <TouchableOpacity
          onPress={() => onSkip(suggestion)}
          style={styles.skipBtn}
        >
          <Text style={[styles.skipText, { color: theme.custom.textSecondary }]}>
            {t('maintenance.skip')}
          </Text>
        </TouchableOpacity>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  badgeRow: {
    flexDirection: 'row',
    marginBottom: Spacing.xs,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    gap: 4,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: 4,
  },
  title: {
    ...Typography.titleSmall,
    fontWeight: '700',
    flex: 1,
  },
  freq: {
    ...Typography.labelSmall,
    fontWeight: '700',
  },
  desc: {
    ...Typography.bodySmall,
    marginBottom: Spacing.md,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  acceptBtn: {
    flex: 1,
  },
  editBtn: {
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
});

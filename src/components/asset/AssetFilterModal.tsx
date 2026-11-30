import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { Text, Chip, Switch } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../hooks/useAppTheme';
import { AppButton } from '../common/AppButton';
import { CATEGORIES } from '../../constants/categories';
import {
  ALL_ASSET_TAGS,
  AssetFilterState,
  AssetGroupFilter,
  AssetSortOption,
  AssetTag,
  DEFAULT_FILTER_STATE,
  DocumentsAvailabilityFilter,
  ExpiryDateRange,
} from '../../logic/search';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type { WarrantyStatus } from '../../types/models';

const WARRANTY_STATUSES: WarrantyStatus[] = [
  'active',
  'expiringSoon',
  'expired',
  'needsConfirmation',
  'unknown',
];

const EXPIRY_RANGES: ExpiryDateRange[] = [
  'all',
  'expired',
  'within30Days',
  'within60Days',
  'within90Days',
  'within1Year',
];

const SORT_OPTIONS: AssetSortOption[] = [
  'recent',
  'expiry',
  'name',
  'priceDesc',
  'priceAsc',
];

interface AssetFilterModalProps {
  visible: boolean;
  filters: AssetFilterState;
  sortBy: AssetSortOption;
  availableBrands: string[];
  availableLocations: string[];
  availableYears: string[];
  onApply: (filters: AssetFilterState, sortBy: AssetSortOption) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export function AssetFilterModal({
  visible,
  filters,
  sortBy,
  availableBrands,
  availableLocations,
  availableYears,
  onApply,
  onClearAll,
  onClose,
}: AssetFilterModalProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const [draftFilters, setDraftFilters] = useState<AssetFilterState>(filters);
  const [draftSort, setDraftSort] = useState<AssetSortOption>(sortBy);

  useEffect(() => {
    if (visible) {
      setDraftFilters(filters);
      setDraftSort(sortBy);
    }
  }, [visible, filters, sortBy]);

  const toggleTag = (tag: AssetTag) => {
    setDraftFilters((prev) => {
      const exists = prev.tags.includes(tag);
      return {
        ...prev,
        tags: exists ? prev.tags.filter((x) => x !== tag) : [...prev.tags, tag],
      };
    });
  };

  const handleReset = () => {
    setDraftFilters(DEFAULT_FILTER_STATE);
    setDraftSort('recent');
    onClearAll();
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.colors.onSurface }]}>
              {t('search.filters')} & {t('search.sort')}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <MaterialCommunityIcons
                name="close"
                size={24}
                color={theme.custom.textSecondary}
              />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
            {/* Sort By */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.sort')}
            </Text>
            <View style={styles.chipsWrap}>
              {SORT_OPTIONS.map((opt) => (
                <Chip
                  key={opt}
                  selected={draftSort === opt}
                  onPress={() => setDraftSort(opt)}
                  style={styles.chip}
                >
                  {t(`search.sortOptions.${opt}`)}
                </Chip>
              ))}
            </View>

            {/* Quick Tags */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.filterGroups.tags')}
            </Text>
            <View style={styles.chipsWrap}>
              {ALL_ASSET_TAGS.map((tag) => (
                <Chip
                  key={tag}
                  selected={draftFilters.tags.includes(tag)}
                  onPress={() => toggleTag(tag)}
                  style={styles.chip}
                >
                  {t(`search.tags.${tag}`)}
                </Chip>
              ))}
            </View>

            {/* Vehicle vs Household */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.filterGroups.assetGroup')}
            </Text>
            <View style={styles.chipsWrap}>
              {(
                [
                  { key: 'all', label: t('search.filterGroups.allAssets') },
                  { key: 'household', label: t('search.filterGroups.household') },
                  { key: 'vehicle', label: t('search.filterGroups.vehicleOnly') },
                ] as { key: AssetGroupFilter; label: string }[]
              ).map((item) => (
                <Chip
                  key={item.key}
                  selected={draftFilters.assetGroup === item.key}
                  onPress={() =>
                    setDraftFilters((prev) => ({ ...prev, assetGroup: item.key }))
                  }
                  style={styles.chip}
                >
                  {item.label}
                </Chip>
              ))}
            </View>

            {/* Category */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.filterGroups.category')}
            </Text>
            <View style={styles.chipsWrap}>
              {CATEGORIES.map((cat) => (
                <Chip
                  key={cat.key}
                  selected={draftFilters.category === cat.key}
                  onPress={() =>
                    setDraftFilters((prev) => ({
                      ...prev,
                      category: prev.category === cat.key ? undefined : cat.key,
                    }))
                  }
                  style={styles.chip}
                >
                  {t(cat.labelKey)}
                </Chip>
              ))}
            </View>

            {/* Warranty Status */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.filterGroups.warrantyStatus')}
            </Text>
            <View style={styles.chipsWrap}>
              {WARRANTY_STATUSES.map((ws) => (
                <Chip
                  key={ws}
                  selected={draftFilters.warrantyStatus === ws}
                  onPress={() =>
                    setDraftFilters((prev) => ({
                      ...prev,
                      warrantyStatus: prev.warrantyStatus === ws ? undefined : ws,
                    }))
                  }
                  style={styles.chip}
                >
                  {t(`warrantyStatus.${ws}`)}
                </Chip>
              ))}
            </View>

            {/* Expiry Date Range */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.filterGroups.expiryRange')}
            </Text>
            <View style={styles.chipsWrap}>
              {EXPIRY_RANGES.map((range) => (
                <Chip
                  key={range}
                  selected={draftFilters.expiryRange === range}
                  onPress={() =>
                    setDraftFilters((prev) => ({ ...prev, expiryRange: range }))
                  }
                  style={styles.chip}
                >
                  {t(`search.expiryRanges.${range}`)}
                </Chip>
              ))}
            </View>

            {/* Brand */}
            {availableBrands.length > 0 && (
              <>
                <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
                  {t('search.filterGroups.brand')}
                </Text>
                <View style={styles.chipsWrap}>
                  {availableBrands.map((brand) => (
                    <Chip
                      key={brand}
                      selected={draftFilters.brand === brand}
                      onPress={() =>
                        setDraftFilters((prev) => ({
                          ...prev,
                          brand: prev.brand === brand ? undefined : brand,
                        }))
                      }
                      style={styles.chip}
                    >
                      {brand}
                    </Chip>
                  ))}
                </View>
              </>
            )}

            {/* Location / Room */}
            {availableLocations.length > 0 && (
              <>
                <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
                  {t('search.filterGroups.location')}
                </Text>
                <View style={styles.chipsWrap}>
                  {availableLocations.map((loc) => (
                    <Chip
                      key={loc}
                      selected={draftFilters.location === loc}
                      onPress={() =>
                        setDraftFilters((prev) => ({
                          ...prev,
                          location: prev.location === loc ? undefined : loc,
                        }))
                      }
                      style={styles.chip}
                    >
                      {loc}
                    </Chip>
                  ))}
                </View>
              </>
            )}

            {/* Purchase Year */}
            {availableYears.length > 0 && (
              <>
                <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
                  {t('search.filterGroups.purchaseYear')}
                </Text>
                <View style={styles.chipsWrap}>
                  {availableYears.map((yr) => (
                    <Chip
                      key={yr}
                      selected={draftFilters.purchaseYear === yr}
                      onPress={() =>
                        setDraftFilters((prev) => ({
                          ...prev,
                          purchaseYear: prev.purchaseYear === yr ? undefined : yr,
                        }))
                      }
                      style={styles.chip}
                    >
                      {yr}
                    </Chip>
                  ))}
                </View>
              </>
            )}

            {/* Documents Available or Missing */}
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('search.filterGroups.documents')}
            </Text>
            <View style={styles.chipsWrap}>
              {(
                [
                  { key: 'all', label: t('search.filterGroups.docsAll') },
                  { key: 'available', label: t('search.filterGroups.docsAvailable') },
                  { key: 'missing', label: t('search.filterGroups.docsMissing') },
                ] as { key: DocumentsAvailabilityFilter; label: string }[]
              ).map((item) => (
                <Chip
                  key={item.key}
                  selected={draftFilters.documentsFilter === item.key}
                  onPress={() =>
                    setDraftFilters((prev) => ({ ...prev, documentsFilter: item.key }))
                  }
                  style={styles.chip}
                >
                  {item.label}
                </Chip>
              ))}
            </View>

            {/* Overdue Maintenance Toggle */}
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: theme.colors.onSurface }]}>
                {t('search.filterGroups.overdueMaintenance')}
              </Text>
              <Switch
                value={draftFilters.overdueMaintenance}
                onValueChange={(val) =>
                  setDraftFilters((prev) => ({ ...prev, overdueMaintenance: val }))
                }
                color={theme.colors.primary}
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <AppButton
              label={t('search.clearAll')}
              variant="outline"
              onPress={handleReset}
              style={styles.footerBtn}
            />
            <AppButton
              label={t('search.applyFilters')}
              variant="primary"
              onPress={() => {
                onApply(draftFilters, draftSort);
                onClose();
              }}
              style={styles.footerBtn}
            />
          </View>
        </View>
      </View>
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
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  title: {
    ...Typography.titleMedium,
    fontWeight: '700',
  },
  scroll: {
    paddingBottom: Spacing.lg,
  },
  groupTitle: {
    ...Typography.labelLarge,
    fontWeight: '700',
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  chip: {
    marginBottom: 2,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  switchLabel: {
    ...Typography.bodyMedium,
    fontWeight: '600',
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.1)',
  },
  footerBtn: {
    flex: 1,
  },
});

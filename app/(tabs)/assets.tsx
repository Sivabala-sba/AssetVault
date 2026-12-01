import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { FAB, ActivityIndicator, Searchbar, Chip, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { SectionHeader } from '../../src/components/common/SectionHeader';
import { EmptyState } from '../../src/components/common/EmptyState';
import { AssetCard } from '../../src/components/asset/AssetCard';
import { AssetFilterModal } from '../../src/components/asset/AssetFilterModal';
import { assetRepository } from '../../src/db/assets';
import {
  ALL_ASSET_TAGS,
  AssetFilterState,
  AssetSortOption,
  AssetTag,
  DEFAULT_FILTER_STATE,
  countActiveFilters,
  filterAndSortAssets,
  getAvailableFilterOptions,
} from '../../src/logic/search';
import { Radius, Spacing, Typography } from '../../src/theme/tokens';
import type { Asset } from '../../src/types/models';

export default function AssetsScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string }>();

  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Search, Filter & Sort state (Stage 8 & 9)
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<AssetFilterState>({
    ...DEFAULT_FILTER_STATE,
    assetGroup: params.filter === 'vehicle' ? 'vehicle' : 'all',
  });

  useEffect(() => {
    if (params.filter === 'vehicle') {
      setFilters((prev) => ({ ...prev, assetGroup: 'vehicle' }));
    }
  }, [params.filter]);
  const [sortBy, setSortBy] = useState<AssetSortOption>('recent');
  const [filterModalVisible, setFilterModalVisible] = useState(false);

  const loadAssets = useCallback(async () => {
    try {
      const data = await assetRepository.getAll();
      setAssets(data);
    } catch (e) {
      console.error('Failed to load assets:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAssets();
    }, [loadAssets])
  );

  const availableOptions = useMemo(() => getAvailableFilterOptions(assets), [assets]);

  const filteredResults = useMemo(
    () => filterAndSortAssets(assets, searchQuery, filters, sortBy),
    [assets, searchQuery, filters, sortBy]
  );

  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);
  const hasActiveSearchOrFilters = Boolean(searchQuery.trim()) || activeFilterCount > 0;

  const handleClearAll = () => {
    setSearchQuery('');
    setFilters(DEFAULT_FILTER_STATE);
    setSortBy('recent');
  };

  const handleToggleTag = (tag: AssetTag) => {
    setFilters((prev) => {
      const exists = prev.tags.includes(tag);
      return {
        ...prev,
        tags: exists ? prev.tags.filter((x) => x !== tag) : [...prev.tags, tag],
      };
    });
  };

  const handleRefresh = () => {
    setRefreshing(true);
    loadAssets();
  };

  const handleAddPress = () => {
    router.push('/asset/add' as any);
  };

  const handleAssetPress = (id: string) => {
    router.push(`/asset/${id}` as any);
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <SectionHeader
        title={t('assets.title')}
        subtitle={
          assets.length > 0
            ? hasActiveSearchOrFilters
              ? t('search.resultsCount', { count: filteredResults.length })
              : t('assets.totalCount', { count: assets.length })
            : undefined
        }
      />

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
        </View>
      ) : assets.length === 0 ? (
        <View style={styles.emptyContainer}>
          <EmptyState
            icon="package-variant-closed-plus"
            title={t('assets.emptyTitle')}
            subtitle={t('assets.emptySubtitle')}
            actionLabel={t('assets.addFirstAsset')}
            onAction={handleAddPress}
          />
        </View>
      ) : (
        <View style={styles.flex}>
          {/* Search Input */}
          <View style={styles.searchContainer}>
            <Searchbar
              placeholder={t('search.placeholder')}
              value={searchQuery}
              onChangeText={setSearchQuery}
              style={[
                styles.searchBar,
                { backgroundColor: theme.custom.surfaceVariant },
              ]}
              inputStyle={styles.searchInput}
              elevation={0}
            />
          </View>

          {/* Filter / Sort / Quick Tags Bar */}
          <View style={styles.controlsBar}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.controlsScroll}
            >
              {/* Filters Button */}
              <TouchableOpacity
                onPress={() => setFilterModalVisible(true)}
                style={[
                  styles.filterButton,
                  {
                    backgroundColor:
                      activeFilterCount > 0
                        ? theme.colors.primary
                        : theme.custom.surfaceVariant,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="filter-variant"
                  size={16}
                  color={activeFilterCount > 0 ? '#ffffff' : theme.colors.onSurface}
                />
                <Text
                  style={[
                    styles.filterButtonText,
                    { color: activeFilterCount > 0 ? '#ffffff' : theme.colors.onSurface },
                  ]}
                >
                  {activeFilterCount > 0
                    ? `${t('search.filters')} (${activeFilterCount})`
                    : t('search.filters')}
                </Text>
              </TouchableOpacity>

              {/* Sort Indicator Button */}
              <TouchableOpacity
                onPress={() => setFilterModalVisible(true)}
                style={[
                  styles.filterButton,
                  { backgroundColor: theme.custom.surfaceVariant },
                ]}
              >
                <MaterialCommunityIcons
                  name="sort"
                  size={16}
                  color={theme.colors.onSurface}
                />
                <Text style={[styles.filterButtonText, { color: theme.colors.onSurface }]}>
                  {t(`search.sortOptions.${sortBy}`)}
                </Text>
              </TouchableOpacity>

              {/* Vehicles Quick Filter (Stage 9) */}
              <Chip
                icon="car-outline"
                selected={filters.assetGroup === 'vehicle'}
                onPress={() =>
                  setFilters((prev) => ({
                    ...prev,
                    assetGroup: prev.assetGroup === 'vehicle' ? 'all' : 'vehicle',
                  }))
                }
                compact
                style={[
                  styles.quickTagChip,
                  filters.assetGroup === 'vehicle' && {
                    backgroundColor: theme.colors.primaryContainer,
                  },
                ]}
                textStyle={
                  filters.assetGroup === 'vehicle'
                    ? { color: theme.colors.primary, fontWeight: '700' }
                    : undefined
                }
              >
                {t('vehicle.quickFilter')}
              </Chip>

              {/* Quick Tags */}
              {ALL_ASSET_TAGS.map((tag) => {
                const selected = filters.tags.includes(tag);
                return (
                  <Chip
                    key={tag}
                    selected={selected}
                    onPress={() => handleToggleTag(tag)}
                    compact
                    style={[
                      styles.quickTagChip,
                      selected && { backgroundColor: theme.colors.primaryContainer },
                    ]}
                    textStyle={
                      selected ? { color: theme.colors.primary, fontWeight: '700' } : undefined
                    }
                  >
                    {t(`search.tags.${tag}`)}
                  </Chip>
                );
              })}

              {/* Clear All Chip */}
              {hasActiveSearchOrFilters && (
                <Chip
                  icon="close"
                  onPress={handleClearAll}
                  compact
                  style={styles.quickTagChip}
                >
                  {t('search.clearAll')}
                </Chip>
              )}
            </ScrollView>
          </View>

          {filteredResults.length === 0 ? (
            <View style={styles.emptyContainer}>
              <EmptyState
                icon="filter-off-outline"
                title={t('search.noMatchTitle')}
                subtitle={t('search.noMatchSubtitle')}
                actionLabel={t('search.clearAll')}
                onAction={handleClearAll}
              />
            </View>
          ) : (
            <FlatList
              data={filteredResults}
              keyExtractor={(item) => item.asset.id}
              renderItem={({ item }) => (
                <AssetCard
                  asset={item.asset}
                  matchedFields={item.matchedFields}
                  tags={item.tags}
                  onTagPress={handleToggleTag}
                  onPress={() => handleAssetPress(item.asset.id)}
                />
              )}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  tintColor={theme.colors.primary}
                  colors={[theme.colors.primary]}
                />
              }
            />
          )}
        </View>
      )}

      {/* Floating Action Button */}
      {assets.length > 0 && (
        <FAB
          icon="plus"
          onPress={handleAddPress}
          style={[styles.fab, { backgroundColor: theme.colors.primary }]}
          color="#ffffff"
          label={t('assets.addAsset')}
        />
      )}

      {/* Filter & Sort Modal */}
      <AssetFilterModal
        visible={filterModalVisible}
        filters={filters}
        sortBy={sortBy}
        availableBrands={availableOptions.brands}
        availableLocations={availableOptions.locations}
        availableYears={availableOptions.purchaseYears}
        onApply={(nextFilters, nextSort) => {
          setFilters(nextFilters);
          setSortBy(nextSort);
        }}
        onClearAll={handleClearAll}
        onClose={() => setFilterModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  searchContainer: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xs,
  },
  searchBar: {
    borderRadius: Radius.md,
    height: 46,
  },
  searchInput: {
    minHeight: 46,
    fontSize: Typography.bodyMedium.fontSize,
  },
  controlsBar: {
    paddingVertical: Spacing.xs,
  },
  controlsScroll: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.xs,
    alignItems: 'center',
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 7,
    borderRadius: Radius.md,
    gap: 5,
  },
  filterButtonText: {
    ...Typography.labelMedium,
    fontWeight: '600',
  },
  quickTagChip: {
    height: 32,
  },
  listContent: {
    paddingVertical: Spacing.sm,
    paddingBottom: Spacing.xxl * 2,
  },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    bottom: Spacing.lg,
    elevation: 6,
  },
});

import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { Searchbar, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { SectionHeader } from '../../src/components/common/SectionHeader';
import { EmptyState } from '../../src/components/common/EmptyState';
import { LoadingSkeleton } from '../../src/components/common/LoadingSkeleton';
import { AssetCard } from '../../src/components/asset/AssetCard';
import { AssetFilterModal } from '../../src/components/asset/AssetFilterModal';
import { assetRepository } from '../../src/db/assets';
import {
  AssetFilterState,
  AssetSortOption,
  AssetTag,
  DEFAULT_FILTER_STATE,
  countActiveFilters,
  filterAndSortAssets,
  getAvailableFilterOptions,
} from '../../src/logic/search';
import { FontFamily, Radius, Spacing, Typography } from '../../src/theme/tokens';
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
      router.setParams({ filter: undefined } as any);
    } else if (params.filter === 'all') {
      setFilters((prev) => ({ ...prev, assetGroup: 'all' }));
      router.setParams({ filter: undefined } as any);
    }
  }, [params.filter, router]);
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
      {/* Top Header with Pill Add Asset CTA */}
      <View style={styles.headerRow}>
        <View style={styles.headerTextCol}>
          <Text style={[styles.headerTitle, { color: theme.colors.onSurface }]}>
            {t('assets.title')}
          </Text>
          {assets.length > 0 && (
            <Text style={[styles.headerSubtitle, { color: theme.custom.textSecondary }]}>
              {hasActiveSearchOrFilters
                ? t('search.resultsCount', { count: filteredResults.length })
                : t('assets.totalCount', { count: assets.length })}
            </Text>
          )}
        </View>
        <TouchableOpacity
          onPress={handleAddPress}
          activeOpacity={0.85}
          style={[
            styles.addPillBtn,
            { backgroundColor: theme.colors.primary },
          ]}
        >
          <MaterialCommunityIcons name="plus" size={17} color="#FFFFFF" />
          <Text style={styles.addPillText}>{t('assets.addAsset')}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <LoadingSkeleton count={5} />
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
          {/* Search Input + Filters Button */}
          <View style={styles.searchRow}>
            <Searchbar
              placeholder={t('search.placeholder')}
              value={searchQuery}
              onChangeText={setSearchQuery}
              style={[
                styles.searchBar,
                {
                  backgroundColor: theme.colors.surface,
                  shadowColor: '#0F172A',
                  shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: theme.dark ? 0.25 : 0.05,
                  shadowRadius: 16,
                },
              ]}
              inputStyle={styles.searchInput}
              elevation={0}
            />
            <TouchableOpacity
              onPress={() => setFilterModalVisible(true)}
              activeOpacity={0.8}
              style={[
                styles.filtersTopBtn,
                {
                  backgroundColor:
                    activeFilterCount > 0 ? theme.colors.primary : theme.colors.surface,
                  shadowColor: '#0F172A',
                  shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: theme.dark ? 0.25 : 0.05,
                  shadowRadius: 16,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="filter-variant"
                size={18}
                color={activeFilterCount > 0 ? '#FFFFFF' : theme.colors.onSurface}
              />
              <Text
                style={[
                  styles.filtersTopBtnText,
                  { color: activeFilterCount > 0 ? '#FFFFFF' : theme.colors.onSurface },
                ]}
              >
                {activeFilterCount > 0
                  ? `${t('search.filters')} (${activeFilterCount})`
                  : t('search.filters')}
              </Text>
            </TouchableOpacity>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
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
  addPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.full,
    shadowColor: '#1D4ED8',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 4,
  },
  addPillText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.sm,
    gap: 10,
  },
  searchBar: {
    flex: 1,
    borderRadius: Radius.lg,
    height: 46,
    elevation: 2,
  },
  searchInput: {
    minHeight: 46,
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  filtersTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 46,
    paddingHorizontal: 14,
    borderRadius: Radius.lg,
    elevation: 2,
  },
  filtersTopBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    paddingVertical: Spacing.sm,
    paddingBottom: 112,
  },
});

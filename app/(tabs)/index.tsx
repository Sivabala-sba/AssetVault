import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path, Defs, LinearGradient as SvgLinearGradient, Stop } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { useSettingsStore } from '../../src/store/settingsStore';
import { EmptyState } from '../../src/components/common/EmptyState';
import { LoadingSkeleton } from '../../src/components/common/LoadingSkeleton';
import { AppTextField } from '../../src/components/common/AppTextField';
import { AppButton } from '../../src/components/common/AppButton';
import { AllClearBanner } from '../../src/components/home/AllClearBanner';
import { CATEGORY_MAP } from '../../src/constants/categories';
import { getComplianceStatus } from '../../src/logic/vehicle';
import { formatINR } from '../../src/logic/formatting';
import { getWarrantyInfo } from '../../src/logic/warranty';
import {
  getTimeOfDayGreetingPeriod,
  MAX_DISPLAY_NAME_LENGTH,
} from '../../src/logic/profile';
import { assetRepository } from '../../src/db/assets';
import { reminderRepository } from '../../src/db/reminders';
import {
  getDashboardData,
  OverdueTaskItem,
  ExpiringSoonItem,
} from '../../src/logic/dashboard';
import { FontFamily, Palette, Spacing, Radius } from '../../src/theme/tokens';
import type { Asset, Reminder } from '../../src/types/models';

export default function HomeScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();

  const [assets, setAssets] = useState<Asset[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [promptNameInput, setPromptNameInput] = useState('');

  const displayName = useSettingsStore((s) => s.displayName);
  const namePromptDismissed = useSettingsStore((s) => s.namePromptDismissed);
  const hasCompletedOnboarding = useSettingsStore((s) => s.hasCompletedOnboarding);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const setDisplayName = useSettingsStore((s) => s.setDisplayName);
  const dismissNamePrompt = useSettingsStore((s) => s.dismissNamePrompt);

  const period = getTimeOfDayGreetingPeriod();
  const greetingText = displayName
    ? period === 'morning'
      ? t('home.goodMorningName', { name: displayName })
      : period === 'afternoon'
      ? t('home.goodAfternoonName', { name: displayName })
      : t('home.goodEveningName', { name: displayName })
    : period === 'morning'
    ? t('home.goodMorning')
    : period === 'afternoon'
    ? t('home.goodAfternoon')
    : t('home.goodEvening');

  const showOneTimeNamePrompt =
    hydrated && hasCompletedOnboarding && !displayName && !namePromptDismissed;

  const loadData = useCallback(async () => {
    try {
      const [allAssets, allReminders] = await Promise.all([
        assetRepository.getAll(),
        reminderRepository.getAll(),
      ]);
      setAssets(allAssets);
      setReminders(allReminders);
    } catch (e) {
      console.error('Failed to load dashboard data:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const dashboard = useMemo(() => {
    return getDashboardData(assets, reminders);
  }, [assets, reminders]);

  const handleAssetPress = (id: string) => {
    router.push(`/asset/${id}` as any);
  };

  const handleOverduePress = (item: OverdueTaskItem) => {
    if (item.asset?.id) {
      router.push(`/asset/${item.asset.id}` as any);
    } else {
      router.push('/(tabs)/reminders' as any);
    }
  };

  const handleExpiringPress = (item: ExpiringSoonItem) => {
    if (item.asset?.id) {
      router.push(`/asset/${item.asset.id}` as any);
    } else if (item.reminder?.assetId && item.reminder.assetId !== 'general') {
      router.push(`/asset/${item.reminder.assetId}` as any);
    } else {
      router.push('/(tabs)/reminders' as any);
    }
  };

  const handleAddFirstAsset = () => {
    router.push('/asset/add' as any);
  };

  const handleViewAllAssets = () => {
    router.push({ pathname: '/(tabs)/assets', params: { filter: 'all' } } as any);
  };

  const handleViewAllReminders = () => {
    router.push('/(tabs)/reminders' as any);
  };

  const hasAlerts =
    dashboard.overdueTasks.length > 0 || dashboard.expiringSoon.length > 0;

  const firstOverdue = dashboard.overdueTasks[0];
  const firstExpiring = dashboard.expiringSoon[0];

  const cardShadowStyle = {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: theme.dark ? 0.28 : 0.05,
    shadowRadius: 16,
    elevation: 2,
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
          />
        }
      >
        {/* Top Greeting Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={[styles.avatarWrap, { backgroundColor: theme.colors.surfaceVariant }]}>
              <Svg width={44} height={44} viewBox="0 0 40 40">
                <Circle cx="20" cy="20" r="20" fill="#E2E8F0" />
                <Circle cx="20" cy="15" r="6.5" fill="#94A3B8" />
                <Path d="M8 36c0-6.6 5.4-11 12-11s12 4.4 12 11" fill="#64748B" />
              </Svg>
            </View>
            <View style={styles.headerTextCol}>
              <Text
                style={[styles.helloTitle, { color: theme.colors.onSurface }]}
              >
                {greetingText}
              </Text>
              <Text
                style={[styles.helloSubtitle, { color: theme.custom.textSecondary }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {t('home.greeting')}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleViewAllReminders}
            accessibilityLabel={t('tabs.reminders')}
            activeOpacity={0.75}
            style={[
              styles.bellButton,
              { backgroundColor: theme.colors.surface },
              cardShadowStyle,
            ]}
          >
            <MaterialCommunityIcons
              name="bell-outline"
              size={22}
              color={theme.colors.onSurface}
            />
            {hasAlerts && (
              <View
                style={[
                  styles.bellDot,
                  { borderColor: theme.colors.surface },
                ]}
              />
            )}
          </TouchableOpacity>
        </View>

        {showOneTimeNamePrompt && (
          <View style={styles.namePromptWrap}>
            <View
              style={[
                styles.namePromptCard,
                { backgroundColor: theme.colors.surface },
                cardShadowStyle,
              ]}
            >
              <Text style={[styles.namePromptTitle, { color: theme.colors.onSurface }]}>
                {t('profile.askNameTitle')}
              </Text>
              <Text style={[styles.namePromptSub, { color: theme.custom.textSecondary }]}>
                {t('profile.askNameSubtitle')}
              </Text>
              <AppTextField
                label={t('profile.displayNameLabel')}
                placeholder={t('profile.displayNamePlaceholder')}
                value={promptNameInput}
                onChangeText={setPromptNameInput}
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                autoCapitalize="words"
              />
              <Text
                style={{
                  fontSize: 12,
                  textAlign: 'right',
                  marginTop: 4,
                  color:
                    MAX_DISPLAY_NAME_LENGTH - promptNameInput.length <= 5
                      ? theme.colors.error
                      : theme.custom.textSecondary,
                }}
              >
                {t('profile.charsRemaining', {
                  count: Math.max(0, MAX_DISPLAY_NAME_LENGTH - promptNameInput.length),
                })}
              </Text>
              <View style={styles.namePromptActions}>
                <AppButton
                  label={t('onboarding.skip')}
                  variant="ghost"
                  onPress={() => {
                    setPromptNameInput('');
                    void dismissNamePrompt();
                  }}
                />
                <AppButton
                  label={t('profile.saveName')}
                  variant="primary"
                  onPress={async () => {
                    await setDisplayName(promptNameInput);
                    setPromptNameInput('');
                  }}
                />
              </View>
            </View>
          </View>
        )}

        {loading ? (
          <View style={styles.bodyPad}>
            <LoadingSkeleton count={4} />
          </View>
        ) : dashboard.summary.totalAssets === 0 ? (
          <View style={styles.emptyContainer}>
            <EmptyState
              icon="package-variant-closed-plus"
              title={t('home.emptyTitle')}
              subtitle={t('home.emptySubtitle')}
              actionLabel={t('home.emptyAction')}
              onAction={handleAddFirstAsset}
            />
          </View>
        ) : (
          <View style={styles.bodyPad}>
            {/* Hero Vault Value Card */}
            <TouchableOpacity
              onPress={handleViewAllAssets}
              activeOpacity={0.92}
              style={styles.heroShadowWrap}
            >
              <LinearGradient
                colors={[...Palette.heroGradient]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.heroCard}
              >
                <View style={styles.heroCircleTop} pointerEvents="none" />
                <View style={styles.heroCircleBottom} pointerEvents="none" />
                <Svg
                  width={160}
                  height={80}
                  viewBox="0 0 180 90"
                  style={styles.heroWave}
                  pointerEvents="none"
                >
                  <Defs>
                    <SvgLinearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.32" />
                      <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.02" />
                    </SvgLinearGradient>
                  </Defs>
                  <Path
                    d="M8 76 C28 72, 34 54, 56 58 C78 62, 86 38, 108 42 C128 45, 142 18, 172 10 L172 86 L8 86 Z"
                    fill="url(#chartFill)"
                  />
                  <Path
                    d="M8 76 C28 72, 34 54, 56 58 C78 62, 86 38, 108 42 C128 45, 142 18, 172 10"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity={0.65}
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                </Svg>

                <Text style={styles.heroTitle}>{t('home.vaultValue')}</Text>
                <View style={styles.heroValueWrap}>
                  <Text style={styles.heroSubLabel}>{t('home.summaryTotalValue')}</Text>
                  <Text style={styles.heroAmount}>
                    {formatINR(dashboard.summary.totalPurchaseValue)}
                  </Text>
                </View>
              </LinearGradient>
            </TouchableOpacity>

            {/* Two Summary Metric Cards */}
            <View style={styles.metricsGrid}>
              <TouchableOpacity
                onPress={handleViewAllAssets}
                activeOpacity={0.8}
                style={[
                  styles.metricCard,
                  { backgroundColor: theme.colors.surface },
                  cardShadowStyle,
                ]}
              >
                <View
                  style={[
                    styles.metricIconCircle,
                    { backgroundColor: theme.colors.primaryContainer },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="package-variant"
                    size={20}
                    color={theme.colors.primary}
                  />
                </View>
                <View style={styles.metricTextCol}>
                  <Text style={[styles.metricValue, { color: theme.colors.onSurface }]}>
                    {dashboard.summary.totalAssets}
                  </Text>
                  <Text
                    style={[styles.metricLabel, { color: theme.custom.textSecondary }]}
                    numberOfLines={2}
                  >
                    {t('home.assetsTracked')}
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleViewAllAssets}
                activeOpacity={0.8}
                style={[
                  styles.metricCard,
                  { backgroundColor: theme.colors.surface },
                  cardShadowStyle,
                ]}
              >
                <View
                  style={[
                    styles.metricIconCircle,
                    { backgroundColor: theme.custom.statusWarningBg },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="shield-check"
                    size={20}
                    color={theme.custom.statusWarning}
                  />
                </View>
                <View style={styles.metricTextCol}>
                  <Text style={[styles.metricValue, { color: theme.colors.onSurface }]}>
                    {dashboard.summary.activeWarrantiesCount}
                  </Text>
                  <Text
                    style={[styles.metricLabel, { color: theme.custom.textSecondary }]}
                    numberOfLines={2}
                  >
                    {t('home.summaryWarrantiesActive')}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Urgent Actions or All Clear */}
            {hasAlerts ? (
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>
                    {t('home.urgentActions')}
                  </Text>
                  <TouchableOpacity onPress={handleViewAllReminders}>
                    <Text style={[styles.seeAllText, { color: theme.colors.primary }]}>
                      {t('home.seeAll')}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.urgentGrid}>
                  {firstOverdue && (
                    <TouchableOpacity
                      onPress={() => handleOverduePress(firstOverdue)}
                      activeOpacity={0.88}
                      style={[styles.urgentCardWrap, cardShadowStyle]}
                    >
                      <LinearGradient
                        colors={[...Palette.urgentCoralGradient]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.urgentCard}
                      >
                        <View style={styles.urgentTop}>
                          <View style={styles.urgentTitleRow}>
                            <Text style={styles.coralTitle}>
                              {t('home.attentionRequired')}
                            </Text>
                            <MaterialCommunityIcons
                              name="alert"
                              size={18}
                              color="#991B1B"
                            />
                          </View>
                          <Text style={styles.coralDesc} numberOfLines={3}>
                            {firstOverdue.reminder.title}{' '}
                            {firstOverdue.daysOverdue === 1
                              ? t('home.overdueByOneDay').toLowerCase()
                              : t('home.overdueBy', {
                                  count: firstOverdue.daysOverdue,
                                }).toLowerCase()}
                          </Text>
                        </View>

                        <View style={styles.urgentFooter}>
                          <View style={styles.dotsRow}>
                            <View style={styles.dotActive} />
                            {dashboard.overdueTasks.length > 1 && (
                              <View style={styles.dotInactive} />
                            )}
                            {dashboard.overdueTasks.length > 2 && (
                              <View style={styles.dotInactive} />
                            )}
                          </View>
                          <View style={styles.urgentChevronCircle}>
                            <MaterialCommunityIcons
                              name="chevron-right"
                              size={16}
                              color="#3B0D06"
                            />
                          </View>
                        </View>
                      </LinearGradient>
                    </TouchableOpacity>
                  )}

                  {firstExpiring && (
                    <TouchableOpacity
                      onPress={() => handleExpiringPress(firstExpiring)}
                      activeOpacity={0.88}
                      style={[styles.urgentCardWrap, cardShadowStyle]}
                    >
                      <LinearGradient
                        colors={[...Palette.urgentAmberGradient]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.urgentCard}
                      >
                        <View style={styles.urgentTop}>
                          <Text style={styles.amberTitle}>
                            {t('home.sectionExpiringSoon')}
                          </Text>
                          <Text style={styles.amberDesc} numberOfLines={3}>
                            {firstExpiring.title} ({firstExpiring.daysRemaining}d)
                            {dashboard.expiringSoon.length > 1
                              ? ` +${dashboard.expiringSoon.length - 1}`
                              : ''}
                          </Text>
                        </View>

                        <View style={styles.urgentFooterEnd}>
                          <View style={styles.urgentChevronCircle}>
                            <MaterialCommunityIcons
                              name="chevron-right"
                              size={16}
                              color="#451A03"
                            />
                          </View>
                        </View>
                      </LinearGradient>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : (
              <AllClearBanner />
            )}

            {/* Vehicles Section */}
            {dashboard.vehicles.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>
                    {t('vehicle.dashboardSection')}
                  </Text>
                  <TouchableOpacity
                    onPress={() =>
                      router.push({
                        pathname: '/(tabs)/assets',
                        params: { filter: 'vehicle' },
                      } as any)
                    }
                  >
                    <Text style={[styles.seeAllText, { color: theme.colors.primary }]}>
                      {t('vehicle.viewAllVehicles')}
                    </Text>
                  </TouchableOpacity>
                </View>

                {dashboard.vehicles.slice(0, 3).map((veh) => {
                  const ins = getComplianceStatus(veh.insuranceExpiry);
                  const isInsuredValid = ins.status === 'valid';
                  return (
                    <TouchableOpacity
                      key={veh.id}
                      onPress={() => handleAssetPress(veh.id)}
                      activeOpacity={0.8}
                      style={[
                        styles.vehicleCard,
                        { backgroundColor: theme.colors.surface },
                        cardShadowStyle,
                      ]}
                    >
                      <View style={styles.vehicleLeft}>
                        <View
                          style={[
                            styles.iconSquare,
                            { backgroundColor: theme.colors.primaryContainer },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="car"
                            size={22}
                            color={theme.colors.primary}
                          />
                        </View>
                        <View style={styles.vehicleInfo}>
                          <Text
                            style={[styles.cardTitle, { color: theme.colors.onSurface }]}
                            numberOfLines={1}
                          >
                            {veh.name}
                          </Text>
                          <View style={styles.pillRow}>
                            {veh.insuranceExpiry ? (
                              <View
                                style={[
                                  styles.statusPill,
                                  {
                                    backgroundColor: isInsuredValid
                                      ? theme.custom.statusActiveBg
                                      : ins.status === 'expiringSoon'
                                      ? theme.custom.statusWarningBg
                                      : theme.custom.statusDangerBg,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusPillText,
                                    {
                                      color: isInsuredValid
                                        ? theme.custom.statusActive
                                        : ins.status === 'expiringSoon'
                                        ? theme.custom.statusWarning
                                        : theme.custom.statusDanger,
                                    },
                                  ]}
                                >
                                  {isInsuredValid
                                    ? t('home.insured')
                                    : t(`warranty.${ins.status}`)}
                                </Text>
                              </View>
                            ) : null}
                            {veh.registrationNumber ? (
                              <View
                                style={[
                                  styles.neutralPill,
                                  { backgroundColor: theme.custom.surfaceVariant },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.neutralPillText,
                                    { color: theme.custom.textSecondary },
                                  ]}
                                >
                                  {veh.registrationNumber}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                      </View>
                      <MaterialCommunityIcons
                        name="chevron-right"
                        size={20}
                        color={theme.custom.textSecondary}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Recent Activity 2-Column Grid */}
            {dashboard.recentAssets.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>
                    {t('home.recentActivity')}
                  </Text>
                  <TouchableOpacity onPress={handleViewAllAssets}>
                    <Text style={[styles.seeAllText, { color: theme.colors.primary }]}>
                      {t('home.seeAll')}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.recentGrid}>
                  {dashboard.recentAssets.map((asset, index) => {
                    const catMeta = CATEGORY_MAP[asset.category];
                    const wInfo = getWarrantyInfo(asset);
                    const wStatus = wInfo.status;
                    const daysLeft = wInfo.daysRemaining;
                    const isOddLast =
                      dashboard.recentAssets.length % 2 === 1 &&
                      index === dashboard.recentAssets.length - 1;

                    const statusColor =
                      wStatus === 'active'
                        ? theme.custom.statusActive
                        : wStatus === 'expiringSoon'
                        ? theme.custom.statusWarning
                        : theme.custom.statusDanger;
                    const statusBg =
                      wStatus === 'active'
                        ? theme.custom.statusActiveBg
                        : wStatus === 'expiringSoon'
                        ? theme.custom.statusWarningBg
                        : theme.custom.statusDangerBg;

                    if (isOddLast) {
                      return (
                        <TouchableOpacity
                          key={asset.id}
                          onPress={() => handleAssetPress(asset.id)}
                          activeOpacity={0.8}
                          style={[
                            styles.recentFullCard,
                            { backgroundColor: theme.colors.surface },
                            cardShadowStyle,
                          ]}
                        >
                          <View style={styles.recentFullLeft}>
                            <View
                              style={[
                                styles.iconSquare,
                                { backgroundColor: theme.colors.primaryContainer },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name={(catMeta?.icon || 'package-variant') as any}
                                size={20}
                                color={theme.colors.primary}
                              />
                            </View>
                            <Text
                              style={[styles.cardTitle, { color: theme.colors.onSurface, flex: 1 }]}
                              numberOfLines={1}
                            >
                              {asset.name}
                            </Text>
                          </View>
                          {daysLeft !== undefined && (
                            <View style={[styles.statusPill, { backgroundColor: statusBg }]}>
                              <Text style={[styles.statusPillText, { color: statusColor }]}>
                                {daysLeft < 0
                                  ? `${Math.abs(daysLeft)}d ago`
                                  : `${daysLeft}d left`}
                              </Text>
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    }

                    return (
                      <TouchableOpacity
                        key={asset.id}
                        onPress={() => handleAssetPress(asset.id)}
                        activeOpacity={0.8}
                        style={[
                          styles.recentHalfCard,
                          { backgroundColor: theme.colors.surface },
                          cardShadowStyle,
                        ]}
                      >
                        <View style={styles.recentTop}>
                          <View
                            style={[
                              styles.iconSquare,
                              { backgroundColor: theme.colors.primaryContainer },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name={(catMeta?.icon || 'package-variant') as any}
                              size={20}
                              color={theme.colors.primary}
                            />
                          </View>
                          <View style={styles.recentTitleCol}>
                            <Text
                              style={[styles.cardTitle, { color: theme.colors.onSurface }]}
                              numberOfLines={2}
                            >
                              {asset.name}
                            </Text>
                            {wStatus !== 'unknown' && (
                              <View
                                style={[
                                  styles.statusPill,
                                  styles.selfStart,
                                  { backgroundColor: statusBg },
                                ]}
                              >
                                <Text style={[styles.statusPillText, { color: statusColor }]}>
                                  {t(`warranty.${wStatus}`)}
                                </Text>
                              </View>
                            )}
                          </View>
                        </View>

                        <View style={styles.recentBottom}>
                          {daysLeft !== undefined && (
                            <Text
                              style={[styles.daysText, { color: theme.custom.textSecondary }]}
                            >
                              {daysLeft < 0
                                ? `${Math.abs(daysLeft)} days ago`
                                : `${daysLeft} days left`}
                            </Text>
                          )}
                          <View
                            style={[
                              styles.neutralPill,
                              { backgroundColor: theme.custom.surfaceVariant },
                            ]}
                          >
                            <Text
                              style={[
                                styles.neutralPillText,
                                { color: theme.custom.textSecondary },
                              ]}
                              numberOfLines={1}
                            >
                              {t(`categories.${asset.category}`)}
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    paddingBottom: 112,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginRight: Spacing.md,
  },
  headerTextCol: {
    flex: 1,
  },
  avatarWrap: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helloTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 23,
  },
  helloSubtitle: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Palette.dotAlert,
    borderWidth: 1.5,
  },
  bodyPad: {
    paddingHorizontal: Spacing.xl,
    gap: Spacing.xl,
  },
  namePromptWrap: {
    paddingHorizontal: Spacing.xl,
    marginBottom: Spacing.lg,
  },
  namePromptCard: {
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  namePromptTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 16,
    fontWeight: '700',
  },
  namePromptSub: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
  },
  namePromptActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xxl,
  },
  heroShadowWrap: {
    borderRadius: Radius.xl,
    shadowColor: '#1D4ED8',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 20,
    elevation: 6,
  },
  heroCard: {
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    overflow: 'hidden',
    position: 'relative',
    gap: Spacing.lg,
  },
  heroCircleTop: {
    position: 'absolute',
    right: -32,
    top: -40,
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  heroCircleBottom: {
    position: 'absolute',
    right: 48,
    bottom: -56,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  heroWave: {
    position: 'absolute',
    right: 10,
    bottom: 10,
  },
  heroTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  heroValueWrap: {
    gap: 2,
  },
  heroSubLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
    color: '#EFF6FF',
  },
  heroAmount: {
    fontFamily: FontFamily.extraBold,
    fontSize: 32,
    fontWeight: '800',
    lineHeight: 38,
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  metricCard: {
    flex: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metricIconCircle: {
    width: 38,
    height: 38,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricTextCol: {
    flex: 1,
    minWidth: 0,
  },
  metricValue: {
    fontFamily: FontFamily.bold,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 24,
  },
  metricLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
  },
  section: {
    gap: Spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  seeAllText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  urgentGrid: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  urgentCardWrap: {
    flex: 1,
    borderRadius: Radius.lg,
  },
  urgentCard: {
    flex: 1,
    borderRadius: Radius.lg,
    padding: 14,
    justifyContent: 'space-between',
    gap: Spacing.md,
    minHeight: 128,
  },
  urgentTop: {
    gap: 6,
  },
  urgentTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
  },
  coralTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    fontWeight: '700',
    color: '#3B0D06',
    flex: 1,
  },
  coralDesc: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
    color: '#3B0D06',
  },
  amberTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    fontWeight: '700',
    color: '#451A03',
  },
  amberDesc: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
    color: '#451A03',
  },
  urgentFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  urgentFooterEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dotActive: {
    width: 14,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B0D06',
  },
  dotInactive: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(59, 13, 6, 0.35)',
  },
  urgentChevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vehicleCard: {
    borderRadius: Radius.lg,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  vehicleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  iconSquare: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vehicleInfo: {
    flex: 1,
    gap: 6,
  },
  cardTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  statusPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  neutralPill: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  neutralPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    fontWeight: '500',
  },
  recentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  recentHalfCard: {
    width: '48%',
    flexGrow: 1,
    borderRadius: Radius.lg,
    padding: 14,
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  recentFullCard: {
    width: '100%',
    borderRadius: Radius.lg,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  recentFullLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  recentTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  recentTitleCol: {
    flex: 1,
    gap: 4,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  recentBottom: {
    gap: 6,
    alignItems: 'flex-start',
  },
  daysText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    fontWeight: '500',
  },
});

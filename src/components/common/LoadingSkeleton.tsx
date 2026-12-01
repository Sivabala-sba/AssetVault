import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { useAppTheme } from '../../hooks/useAppTheme';
import { Radius, Spacing } from '../../theme/tokens';

interface LoadingSkeletonProps {
  count?: number;
  variant?: 'card' | 'detail';
}

export function LoadingSkeleton({ count = 4, variant = 'card' }: LoadingSkeletonProps) {
  const theme = useAppTheme();
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  const blockColor = theme.custom.surfaceVariant;

  if (variant === 'detail') {
    return (
      <View style={styles.container}>
        <Animated.View
          style={[styles.heroSkeleton, { backgroundColor: blockColor, opacity: pulse }]}
        />
        <Animated.View
          style={[styles.sectionSkeleton, { backgroundColor: blockColor, opacity: pulse }]}
        />
        <Animated.View
          style={[styles.sectionSkeleton, { backgroundColor: blockColor, opacity: pulse }]}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {Array.from({ length: count }).map((_, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.cardSkeleton,
            { backgroundColor: blockColor, opacity: pulse },
          ]}
        >
          <View style={[styles.thumb, { backgroundColor: theme.custom.border }]} />
          <View style={styles.lines}>
            <View style={[styles.lineLong, { backgroundColor: theme.custom.border }]} />
            <View style={[styles.lineShort, { backgroundColor: theme.custom.border }]} />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  cardSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    gap: Spacing.md,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
  },
  lines: {
    flex: 1,
    gap: Spacing.xs,
  },
  lineLong: {
    height: 16,
    borderRadius: Radius.sm,
    width: '75%',
  },
  lineShort: {
    height: 12,
    borderRadius: Radius.sm,
    width: '45%',
  },
  heroSkeleton: {
    height: 104,
    borderRadius: Radius.lg,
    marginBottom: Spacing.sm,
  },
  sectionSkeleton: {
    height: 160,
    borderRadius: Radius.lg,
    marginBottom: Spacing.sm,
  },
});

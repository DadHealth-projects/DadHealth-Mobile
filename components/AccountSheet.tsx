import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import {
  useNavigation,
  useRoute,
  type NavigationProp,
} from '@react-navigation/native';

import { useAuth } from '../contexts/AuthContext';
import { useDashboard } from '../hooks/useDashboard';
import { colors } from '../theme';
import type { AppStackParamList } from '../navigation/AppNavigator';
import { navigateToProSubscription } from '../lib/proNavigation';
import { useEntitlement } from '../hooks/useEntitlement';

const SCREEN_HEIGHT = Dimensions.get('window').height;
/** Slide + backdrop-fade duration (ms). */
const ANIM_MS = 300;
/** Drag distance past which release dismisses the sheet. */
const DISMISS_THRESHOLD = 110;

type AccountSheetProps = {
  visible: boolean;
  onClose: () => void;
  variant?: 'navigation' | 'account';
  activeSection?: DashboardSection;
  onSelectSection?: (section: DashboardSection) => void;
};

export type DashboardSection = 'HOME' | 'FITNESS' | 'MIND' | 'BOND' | 'COMMUNITY' | 'PROGRESS';

type Row = {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  onPress: () => void;
  /** Destructive rows (Log Out) render in red with no chevron. */
  destructive?: boolean;
  active?: boolean;
};

/**
 * Modern mobile Account Sheet — a custom animated bottom sheet (Apple Fitness /
 * Spotify / GitHub Mobile style) replacing the old avatar → Profile navigation.
 *
 * UX-only: it owns overlay, backdrop, animation, menu rows and close gestures.
 * Everything auth-related comes from `useAuth()`; no auth logic lives here.
 *
 * Built on RN's built-in `Animated` + `Modal` (NOT Reanimated) — same reason as
 * FadeInView: Reanimated's worklets runtime can crash under Expo Go here.
 */
export default function AccountSheet({
  visible,
  onClose,
  variant = 'account',
  activeSection,
  onSelectSection,
}: AccountSheetProps) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const route = useRoute();
  const { session, user, signOut } = useAuth();
  const ownerScope = useMemo(() => ({ owner: user?.id }), [user?.id]);
  const currentOwner = useRef(ownerScope);
  currentOwner.current = ownerScope;
  const pendingMembership = useRef<{ scope: typeof ownerScope; action: () => void } | null>(null);
  useEffect(() => {
    currentOwner.current = ownerScope;
    pendingMembership.current = null;
    return () => { if (currentOwner.current === ownerScope) currentOwner.current = { owner: undefined }; };
  }, [ownerScope]);
  // Shared dashboard store — no extra fetch. Pro members should never be shown
  // an upgrade entry point.
  const { data: dashboardData, loading: dashboardLoading } = useDashboard(user?.id);
  const entitlement = useEntitlement({ isPro: dashboardData?.isPro ?? null, trialActive: dashboardData?.trialActive ?? null, loading: dashboardLoading });
  const isConfirmedFree = !dashboardLoading && entitlement.can('mind_plan') === false;

  // Keep the Modal mounted through the exit animation: `mounted` trails `visible`.
  const [mounted, setMounted] = useState(visible);
  const [sheetHeight, setSheetHeight] = useState(SCREEN_HEIGHT * 0.5);

  // translateY in px: 0 = fully open, sheetHeight = fully closed (off-screen).
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  const visibilityCycle = useMemo(() => ({ visible, ownerScope }), [visible, ownerScope]);
  const currentCycle = useRef(visibilityCycle);
  currentCycle.current = visibilityCycle;
  const openingFrame = useRef<number | null>(null);
  const dismissalCycle = useRef<typeof visibilityCycle | null>(null);
  const cancelOpeningFrame = () => {
    if (openingFrame.current !== null) cancelAnimationFrame(openingFrame.current);
    openingFrame.current = null;
  };
  const animateTo = (toValue: number, onDone?: () => void) => {
    const cycle = currentCycle.current;
    if (toValue === 0 && !cycle.visible) return;
    Animated.timing(translateY, {
      toValue,
      duration: ANIM_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && currentCycle.current === cycle) onDone?.();
    });
  };

  useEffect(() => {
    currentCycle.current = visibilityCycle;
    cancelOpeningFrame();
    dismissalCycle.current = null;
    if (visible) {
      // A reopened sheet must never execute an earlier membership request.
      pendingMembership.current = null;
      setMounted(true);
      translateY.setValue(SCREEN_HEIGHT);
      openingFrame.current = requestAnimationFrame(() => {
        openingFrame.current = null;
        if (currentCycle.current === visibilityCycle) animateTo(0);
      });
    } else if (mounted) {
      animateTo(sheetHeight, () => {
        dismissalCycle.current = visibilityCycle;
        setMounted(false);
      });
    }
    return () => {
      cancelOpeningFrame();
      dismissalCycle.current = null;
      if (currentCycle.current === visibilityCycle) currentCycle.current = { ...visibilityCycle };
      translateY.stopAnimation();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibilityCycle]);

  const onLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0 && Math.abs(h - sheetHeight) > 1) setSheetHeight(h);
  };

  // Backdrop fades in lock-step with the slide (fully open → 1, closed → 0).
  const backdropOpacity = translateY.interpolate({
    inputRange: [0, sheetHeight],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  // Drag-down-to-dismiss (optional polish). Only claims downward drags.
  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, g) =>
        g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_evt, g) => {
        if (g.dy > 0) translateY.setValue(g.dy);
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy > DISMISS_THRESHOLD || g.vy > 0.8) {
          onClose();
        } else {
          animateTo(0);
        }
      },
    })
  ).current;

  /** Close the sheet, then run an action once its exit animation is done. */
  const closeThen = (action?: () => void) => {
    onClose();
    if (action) setTimeout(action, ANIM_MS);
  };

  const closeMembership = (action: () => void) => {
    if (pendingMembership.current || currentOwner.current !== ownerScope) return;
    cancelOpeningFrame();
    pendingMembership.current = { scope: ownerScope, action };
    onClose();
  };
  const finishMembershipDismissal = () => {
    const next = pendingMembership.current;
    if (currentOwner.current !== ownerScope || next?.scope !== ownerScope) return;
    if (visible || mounted || currentCycle.current !== visibilityCycle || dismissalCycle.current !== visibilityCycle) return;
    dismissalCycle.current = null;
    pendingMembership.current = null;
    next.action();
  };

  const dashboardRows: Array<{ icon: keyof typeof Feather.glyphMap; title: string; section: DashboardSection }> = [
    { icon: 'home', title: 'Home', section: 'HOME' },
    { icon: 'activity', title: 'Body', section: 'FITNESS' },
    { icon: 'wind', title: 'Mind', section: 'MIND' },
    { icon: 'heart', title: 'Bond', section: 'BOND' },
    { icon: 'users', title: 'Community', section: 'COMMUNITY' },
    { icon: 'bar-chart-2', title: 'Dad Health Score', section: 'PROGRESS' },
  ];

  // Keep one membership destination for Free and current members. Only confirmed
  // Free users see upgrade wording; unknown entitlement stays neutral.
  const membershipRows: Row[] = session ? [
    {
      icon: 'award',
      title: isConfirmedFree ? 'Upgrade to Pro' : 'Dad Health Pro',
      onPress: () => closeMembership(() => {
        if (isConfirmedFree) {
          navigateToProSubscription(navigation, 'account', 'Dad Health Pro', user?.id);
        } else {
          navigation.navigate('ProSubscription', { source: 'account_membership', context: 'Membership', feature: 'account_membership' });
        }
      }),
    },
  ] : [];

  const navigationRows: Row[] = dashboardRows.map((row) => ({
    icon: row.icon,
    title: row.title,
    active: activeSection === row.section,
    onPress: () => closeThen(() => onSelectSection?.(row.section)),
  }));

  const accountRows: Row[] = session
    ? [
        {
          icon: 'user',
          title: 'Profile',
          active: route.name === 'Profile',
          onPress: () => closeThen(() => navigation.navigate('Profile')),
        },
        ...membershipRows,
        {
          icon: 'settings',
          title: 'Settings',
          active: route.name === 'Settings',
          onPress: () => closeThen(() => navigation.navigate('Settings')),
        },
      ]
    : [
        {
          icon: 'log-in',
          title: 'Login',
          onPress: () => closeThen(() => navigation.navigate('Login')),
        },
        ...membershipRows,
      ];

  const rows = variant === 'navigation' ? navigationRows : accountRows;

  // Close the native sheet before the auth tree updates to avoid interrupting
  // its dismissal animation.
  const handleSignOut = () => {
    onClose();
    setTimeout(() => void signOut(), ANIM_MS);
  };

  const email = user?.email ?? null;

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
      onDismiss={finishMembershipDismissal}
    >
      {/* Backdrop */}
      <Animated.View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          opacity: backdropOpacity,
        }}
      >
        <Pressable
          style={{ flex: 1 }}
          accessibilityRole="button"
          accessibilityLabel={variant === 'navigation' ? 'Close navigation menu' : 'Close account menu'}
          onPress={onClose}
        />
      </Animated.View>

      {/* Sheet */}
      <Animated.View
        onLayout={onLayout}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          flexShrink: 1,
          maxHeight: variant === 'navigation' ? '80%' : SCREEN_HEIGHT * 0.9,
          overflow: 'hidden',
          transform: [{ translateY }],
        }}
        className="bg-surface rounded-t-[28px] border-t border-track"
      >
        <SafeAreaView edges={['bottom']} style={{ flexShrink: 1, minHeight: 0 }}>
          <View
            className="pt-md"
            style={{ flexShrink: 1, minHeight: 0 }}

          >
            {/* Grab handle */}
            <View {...panResponder.panHandlers}>
              <View className="h-[5px] w-[40px] rounded-full bg-track self-center mb-lg" />
            </View>

            {/* Header */}
            <View style={{ flexShrink: 0 }} className="mb-md px-[20px] gap-xs">
              <Text className="font-heading-bold text-lime text-[13px] tracking-[2px] uppercase">
                {variant === 'navigation' ? 'Navigate' : 'Account'}
              </Text>
              {variant === 'account' && session && email ? (
                <Text className="font-body text-subtle text-[14px] leading-[20px]">
                  {email}
                </Text>
              ) : null}
            </View>

            {/* Menu rows */}
            <ScrollView
              style={{ flexShrink: 1, minHeight: 0 }}
              showsVerticalScrollIndicator={false}
              contentContainerClassName="px-[20px] pb-lg"
            >
              <View className="gap-xs">
                {rows.map((row) => (
                  <AccountRow key={row.title} {...row} />
                ))}
              </View>

              {variant === 'account' && session ? (
                <>
                  <View className="h-[1px] bg-track my-md" />
                  <AccountRow
                    icon="log-out"
                    title="Log Out"
                    destructive
                    onPress={handleSignOut}
                  />
                </>
              ) : null}
            </ScrollView>
          </View>
        </SafeAreaView>
      </Animated.View>
    </Modal>
  );
}

function AccountRow({ icon, title, onPress, destructive, active }: Row) {
  const tint = destructive ? '#F87171' : colors.lime;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={active ? { selected: true } : undefined}
      style={{ borderCurve: 'continuous' }}
      className={`min-h-[56px] flex-row items-center gap-md rounded-[18px] px-sm active:bg-surface-raised ${
        active ? 'bg-olive-tint' : ''
      }`}
    >
      <View
        className={`h-[40px] w-[40px] rounded-full items-center justify-center ${active ? '' : 'bg-surface-raised'}`}
        style={destructive ? { backgroundColor: 'rgba(248,113,113,0.1)' } : undefined}
      >
        <Feather name={icon} size={19} color={tint} />
      </View>

      <Text
        className={`flex-1 font-heading text-[20px] uppercase ${
          destructive ? 'text-[#F87171]' : active ? 'text-lime' : 'text-white'
        }`}
      >
        {title}
      </Text>

      {!destructive ? (
        <Feather name="chevron-right" size={20} color={active ? colors.lime : colors.textSecondary} />
      ) : null}
    </Pressable>
  );
}

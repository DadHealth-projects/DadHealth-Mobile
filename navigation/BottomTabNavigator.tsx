import GuestBody from '../screens/guest/GuestBody';
import GuestBond from '../screens/guest/GuestBond';
import GuestMind from '../screens/guest/GuestMind';
import { useAuth } from '../contexts/AuthContext';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, View, Text, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  createBottomTabNavigator,
  BottomTabBarProps,
  BottomTabBarHeightCallbackContext,
} from '@react-navigation/bottom-tabs';

import HomeTabScreen from '../screens/HomeTabScreen';
import FitnessScreen from '../screens/FitnessScreen';
import MindScreen from '../screens/MindScreen';
import BondScreen from '../screens/BondScreen';
import CommunityScreen from '../screens/CommunityScreen';
import { colors } from '../theme';
import type { AppStackParamList } from './AppNavigator';
import { TAB_BAR_FAB_SIZE, TAB_BAR_HEIGHT, TAB_LABEL_MAX_SCALE, tabBarBottomOffset } from './tabBarLayout';
import type { NavigationProp } from '@react-navigation/native';

export type BottomTabsParamList = {
  Home: { notificationOperation?: string; openScoreDetail?: boolean; openWeeklyReport?: string; openDailyCheckIn?: boolean } | undefined;
  Mind: { notificationOperation?: string; openPersonalisedPlan?: boolean } | undefined;
  Fit: { notificationOperation?: string; openWorkoutLibrary?: boolean } | undefined;
    Bond: { notificationOperation?: string; revealPresentDad?: boolean; openPresentDad?: string; completedPresentDadSessionId?: string } | undefined;
  Squad: {notificationOperation?: string} | undefined;
};

const Tab = createBottomTabNavigator<BottomTabsParamList>();

type TabMeta = {
  label: string;
  icon: keyof typeof Feather.glyphMap;
};

const TAB_META: Record<keyof BottomTabsParamList, TabMeta> = {
  Home: { label: 'Today', icon: 'home' },
  Mind: { label: 'Mind', icon: 'wind' },
  Fit: { label: 'Body', icon: 'activity' },
  Bond: { label: 'Bond', icon: 'heart' },
  Squad: { label: 'Community', icon: 'users' },
};

const INACTIVE = colors.textSecondary;

function MockupTabBar({ state, navigation, insets }: BottomTabBarProps) {
  const { user } = useAuth();
  const reportHeight = useContext(BottomTabBarHeightCallbackContext);
  const bottomSpacing = tabBarBottomOffset(insets.bottom);
  const [logSheetOpen, setLogSheetOpen] = useState(false);
  const closingRef = useRef(false);
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(new Animated.Value(400)).current;
  const rootNavigation = navigation.getParent<NavigationProp<AppStackParamList>>();

  useEffect(() => {
    if (!logSheetOpen) return;

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(sheetTranslateY, {
        toValue: 0,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [backdropOpacity, logSheetOpen, sheetTranslateY]);

  const openLogSheet = () => {
    closingRef.current = false;
    backdropOpacity.setValue(0);
    sheetTranslateY.setValue(400);
    setLogSheetOpen(true);
  };

  const dismissLogSheet = (afterDismiss?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    backdropOpacity.stopAnimation();
    sheetTranslateY.stopAnimation();

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(sheetTranslateY, {
        toValue: 400,
        duration: 210,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      setLogSheetOpen(false);
      closingRef.current = false;
      afterDismiss?.();
    });
  };

  const renderTab = (route: (typeof state.routes)[number], index: number) => {
    const meta = TAB_META[route.name as keyof BottomTabsParamList];
    const focused = state.index === index;
    const tint = focused ? colors.lime : INACTIVE;
    const onPress = () => {
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });

      if (!focused && !event.defaultPrevented) {
        navigation.navigate(route.name as never);
      }
    };

    return (
      <Pressable
        key={route.key}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={meta.label}
        className="min-h-[56px] min-w-0 flex-1 active:opacity-75"
      >
        <View
          style={{ borderCurve: 'continuous', borderRadius: 22, overflow: 'hidden' }}
          className={`flex-1 items-center justify-center gap-[3px] rounded-[22px] px-[2px] ${focused ? 'bg-olive-tint' : ''}`}
        >
          <Feather name={meta.icon} size={22} color={tint} />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
            className={`w-full text-center font-body-semibold text-[11px] ${focused ? 'text-lime' : 'text-subtle'}`}
          >
            {meta.label}
          </Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View
      className="absolute left-0 right-0 z-50 bg-transparent px-[12px]"
      style={{ bottom: bottomSpacing }}
      onLayout={({ nativeEvent }) => reportHeight?.(nativeEvent.layout.height)}
      pointerEvents="box-none"
    >
      {user?.id ? (
        <View className="mb-[10px] flex-row items-end justify-end gap-[12px] px-[8px]" pointerEvents="box-none">
          <Pressable
            onPress={openLogSheet}
            accessibilityRole="button"
            accessibilityLabel="LOG"
            accessibilityHint="Log a workout, Bond time or Mind activity"
            className="items-center justify-center rounded-full bg-lime active:opacity-85"
            style={{
              width: TAB_BAR_FAB_SIZE,
              height: TAB_BAR_FAB_SIZE,
              marginBottom: 4,
              shadowColor: '#555555',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.45,
              shadowRadius: 6,
              elevation: 8,
            }}
          >
            <Feather name="plus" size={28} color={colors.dark} />
          </Pressable>
        </View>
      ) : null}
      <View
        style={{ minHeight: TAB_BAR_HEIGHT, borderCurve: 'continuous', borderRadius: 34 }}
        className="flex-row rounded-[34px] border border-track bg-surface p-[6px]"
      >
        {state.routes.map((route, index) => renderTab(route, index))}
      </View>

      <Modal
        visible={!!user?.id && logSheetOpen}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => dismissLogSheet()}
      >
        <View className="flex-1 justify-end">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close LOG sheet"
            onPress={() => dismissLogSheet()}
            className="absolute inset-0"
          >
            <Animated.View
              className="flex-1 bg-black/60"
              style={{ opacity: backdropOpacity }}
            />
          </Pressable>
          <Animated.View
            className="rounded-t-[28px] border-t border-track bg-surface px-[20px] pt-3"
            style={{ paddingBottom: Math.max(insets.bottom, 12), transform: [{ translateY: sheetTranslateY }] }}
          >
            <View className="mb-[15px] h-[5px] w-[40px] self-center rounded-full bg-track" />
            <Text className="font-heading-bold text-[13px] tracking-[2px] text-lime">
              LOG
            </Text>
            <Text className="mb-[13px] mt-1 font-body text-[14px] text-subtle">
              Choose what you want to log.
            </Text>
            {[
              {
                label: 'Log workout',
                icon: 'activity' as const,
                action: () => rootNavigation?.navigate('ManualActivityLog', { pillar: 'body' }),
              },
              {
                label: 'Log Bond time',
                icon: 'heart' as const,
                action: () => rootNavigation?.navigate('ManualActivityLog', { pillar: 'bond' }),
              },
              {
                label: 'Log Mind activity',
                icon: 'wind' as const,
                action: () => rootNavigation?.navigate('ManualActivityLog', { pillar: 'mind' }),
              },
            ].map((item) => (
              <Pressable
                key={item.label}
                onPress={() => dismissLogSheet(item.action)}
                accessibilityRole="button"
                className="min-h-[56px] flex-row items-center border-t border-track"
              >
                <View className="h-[36px] w-[36px] items-center justify-center rounded-full bg-olive-tint">
                  <Feather name={item.icon} size={18} color={colors.lime} />
                </View>
                <Text className="ml-[13px] font-heading text-[19px] uppercase text-white">
                  {item.label}
                </Text>
                <View className="ml-auto">
                  <Feather name="chevron-right" size={17} color={INACTIVE} />
                </View>
              </Pressable>
            ))}
            <Pressable
              onPress={() => dismissLogSheet()}
              accessibilityRole="button"
              className="mt-1 min-h-[42px] items-center justify-center"
            >
              <Text className="font-body-semibold text-[15px] text-subtle">
                Cancel
              </Text>
            </Pressable>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

export default function BottomTabNavigator() {
  const { user } = useAuth();
  return (
    <Tab.Navigator
      initialRouteName="Home"
      screenOptions={{
        headerShown: false,
        lazy: true,
        animation: 'fade',
        sceneStyle: { backgroundColor: colors.dark },
        tabBarStyle: {
          position: 'absolute',
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          elevation: 0,
        },
      }}
      tabBar={(props) => <MockupTabBar {...props} />}
    >
      <Tab.Screen name="Home" component={HomeTabScreen} />
      <Tab.Screen name="Mind" component={user?.id ? MindScreen : GuestMind} />
      <Tab.Screen name="Fit" component={user?.id ? FitnessScreen : GuestBody} />
      <Tab.Screen name="Bond" component={user?.id ? BondScreen : GuestBond} />
      <Tab.Screen name="Squad" component={CommunityScreen} />
    </Tab.Navigator>
  );
}

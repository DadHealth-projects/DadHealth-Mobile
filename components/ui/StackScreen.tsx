import React from 'react';
import { ScrollView, type ScrollViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FormScrollView } from '../FormKeyboard';
import { colors } from '../../theme';

type StackScreenProps = {
  /** Usually a <StackHeader />; scrolls with the content. */
  header: React.ReactNode;
  children: React.ReactNode;
  /** Forms use the shared keyboard-aware scroll view. */
  form?: boolean;
  refreshControl?: ScrollViewProps['refreshControl'];
  scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>>;
  /** Content rendered outside the scroll view (sheets, modals). */
  overlay?: React.ReactNode;
};

/** Rings pushed-screen shell: dark background, both safe areas, 20pt gutters, 16pt section rhythm. */
export default function StackScreen({ header, children, form = false, refreshControl, scrollRef, overlay }: StackScreenProps) {
  const Scroll = form ? FormScrollView : ScrollView;
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.dark }}>
      <Scroll
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
        contentContainerClassName="px-[20px] pt-sm pb-xl gap-[16px]"
      >
        {header}
        {children}
      </Scroll>
      {overlay}
    </SafeAreaView>
  );
}

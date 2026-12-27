import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, Text, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { colors } from '../../theme';
import PillButton from './PillButton';

type Props = {
  title: string;
  message?: string | null;
  success?: boolean;
  deferred?: boolean;
  dismissLabel?: string;
  action?: { label: string; onPress: () => void };
  onDismissed?: () => void;
};

// Several sections can report the same failure. Present one native dialog at
// a time, owned by the originating screen (including sheets and nested forms).
type Ticket = { message: string; show: () => void };
const pending = new Set<Ticket>();

function release(ticket: Ticket) {
  const first = pending.values().next().value;
  if (pending.delete(ticket) && first === ticket) pending.values().next().value?.show();
}

export default function MessageModal(props: Props) {
  if (!props.message) return null;
  return <Dialog key={props.message} {...props} message={props.message} />;
}

function Dialog({ title, message, success, deferred, dismissLabel = 'Close', action, onDismissed }: Props & { message: string }) {
  const navigation = useContext(NavigationContext);
  const [phase, setPhase] = useState<'waiting' | 'visible' | 'closing' | 'done'>('waiting');
  const finished = useRef(false);
  const ticket = useRef<Ticket>({ message, show: () => setPhase('visible') });

  useEffect(() => {
    const current = ticket.current;
    if (finished.current) return;
    if (deferred) {
      setPhase('waiting');
      return;
    }
    if (navigation && !navigation.isFocused()) return;
    if ([...pending].some(item => item.message === message)) return;
    pending.add(current);
    if (pending.size === 1) current.show();
    const unsubscribe = navigation?.addListener('blur', () => {
      finished.current = true;
      setPhase('done');
      release(current);
    });
    return () => {
      unsubscribe?.();
      release(current);
    };
  }, [message, navigation, deferred]);

  const dismissed = useCallback(() => {
    if (phase !== 'closing' || !pending.has(ticket.current)) return;
    finished.current = true;
    release(ticket.current);
    setPhase('done');
    onDismissed?.();
  }, [phase, onDismissed]);

  useEffect(() => {
    if (Platform.OS !== 'ios') dismissed();
  }, [dismissed]);

  if (deferred || phase === 'waiting' || phase === 'done') return null;
  const close = () => setPhase('closing');
  return (
    <Modal visible={phase === 'visible'} transparent animationType={Platform.OS === 'ios' ? 'fade' : 'none'}
      onDismiss={dismissed} onRequestClose={close}>
      <View className="flex-1 bg-black/70 items-center justify-center p-[20px]">
        <View accessibilityViewIsModal style={{ borderCurve: 'continuous' }}
          className="w-full max-w-[480px] max-h-[90%] rounded-[28px] border border-track bg-surface p-[24px] gap-sm">
          <ScrollView bounces={false} contentContainerClassName="gap-sm" style={{ flexGrow: 0 }}>
            <View className="h-[64px] w-[64px] rounded-full bg-olive-tint items-center justify-center self-center mb-sm">
              <Feather name={success ? 'check' : 'info'} size={28} color={colors.lime} />
            </View>
            <Text accessibilityRole="header" className="font-heading text-white text-[30px] leading-[33px] uppercase text-center">
              {title}
            </Text>
            <Text accessibilityRole="alert" className="font-body text-subtle text-[15px] leading-[22px] text-center mb-md">
              {message}
            </Text>
          </ScrollView>
          {action ? <PillButton label={action.label} onPress={action.onPress} /> : null}
          <PillButton label={dismissLabel} variant={action ? 'secondary' : 'primary'} onPress={close} />
        </View>
      </View>
    </Modal>
  );
}

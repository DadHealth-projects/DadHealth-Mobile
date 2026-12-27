import MessageModal from '../ui/MessageModal';
import ButtonLoadingLine from '../ui/ButtonLoadingLine';
import { FormScrollView as ScrollView } from '../FormKeyboard';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { saveCancellationFeedback, type CancellationReason, type MembershipSubscription } from '../../lib/nativeSubscriptions';
import { colors } from '../../theme';

export const REASONS: ReadonlyArray<{ value: CancellationReason; label: string }> = [
  { value: 'too_expensive', label: 'Too expensive' },
  { value: 'not_using', label: 'Not using it enough' },
  { value: 'missing_feature', label: 'Missing a feature' },
  { value: 'technical_problem', label: 'Technical problem' },
  { value: 'other', label: 'Other' },
];
type Props = {
  owner: string; subscriptions: MembershipSubscription[] | null; loading: boolean; loadError: string | null;
  refresh(): Promise<boolean>; manage(id: string): Promise<boolean>; onClose(): void;
  returnState: string; offline: boolean;
};
// Brief 01: after "Cancel subscription", one screen asks why (five reasons plus optional free text).
type Step = 'reason' | 'handoff' | 'receipt';
export default function CancellationFlow({ owner, subscriptions, loading, loadError, refresh, manage, onClose, returnState, offline }: Props) {
  const [step, setStep] = useState<Step>('reason');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState<CancellationReason | null>(null);
  const [details, setDetails] = useState('');
  const [activeAction, setActiveAction] =
    useState<'save' | 'skip' | null>(null);
  const busy = activeAction !== null;
  const [error, setError] = useState<string | null>(null);
  const scope = useRef({ owner, alive: true, busy: false });
  if (scope.current.owner !== owner) scope.current = { owner, alive: true, busy: false };
  const intent = useRef<{ id: string; subscriptionId: string; reason: CancellationReason; details: string; saved: boolean } | null>(null);
  useEffect(() => {
    const current = scope.current; current.alive = true;
    void refresh();
    return () => { current.alive = false; };
  }, [owner, refresh]);
  const eligible = (subscriptions ?? []).filter(item => item.provider === 'apple' && item.canCancel);
  const selected = (subscriptions ?? []).find(item => item.provider === 'apple' && item.id === selectedId)
    ?? (selectedId === null && eligible.length === 1 ? eligible[0] : null);
  const provider = selected ? 'Apple' : null;
  const locked = intent.current !== null;
  const back = () => {
    if (busy) return;
    setError(null);
    if (step === 'reason' || step === 'receipt') onClose();
    else setStep('reason');
  };
  const continueFromReason = () => {
    if (!selected || !reason || scope.current.busy) return;
    setSelectedId(selected.id);
    setStep('handoff');
  };
  const handoff = async (save: boolean) => {
    const current = scope.current;
    if (!current.alive || current.owner !== owner || current.busy || offline || !selected || !reason) return;
    current.busy = true; setActiveAction(save ? 'save' : 'skip'); setError(null);
    const valid = () => current.alive && scope.current === current;
    try {
      if (save) {
        intent.current ??= { id: Crypto.randomUUID(), subscriptionId: selected.id, reason, details: details.trim(), saved: false };
        const attempt = intent.current;
        if (attempt.subscriptionId !== selected.id || attempt.reason !== reason || attempt.details !== details.trim()) {
          setError('Retry your original answer or continue without saving feedback.'); return;
        }
        if (!attempt.saved) {
          try {
            await saveCancellationFeedback(owner, attempt);
            if (!valid()) return;
            attempt.saved = true;
          } catch {
            if (valid()) setError('We could not confirm your feedback was saved. Retry or continue without saving.');
            return;
          }
        }
        if (valid()) setStep('receipt');
      }
      const opened = await manage(selected.id);
      if (!valid()) return;
      if (!opened) setError('We could not open subscription management. Please try again.');
      else if (!intent.current?.saved) onClose();
    } catch {
      if (valid()) setError('We could not open subscription management. Please try again.');
    } finally { current.busy = false; if (valid()) setActiveAction(null); }
  };
  const title = !selected && eligible.length > 1 ? 'Choose subscription'
    : step === 'reason' ? 'Tell us why'
    : step === 'handoff' ? `Manage with\n${provider ?? 'your provider'}` : 'Thanks for\nyour feedback';
  const description = step === 'reason' ? 'We’re sorry to see you go. What’s the main reason for cancelling?'
    : step === 'handoff' ? `You’ll be taken to Apple’s subscription settings to cancel your Dad Health subscription.`
    : 'We’ve received your feedback. You can manage your subscription anytime with your provider.';
  return (
    <SafeAreaView edges={['top','bottom']} className="flex-1 bg-dark">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="flex-grow px-[20px] pt-sm pb-lg gap-[16px]">
        <Pressable onPress={back} disabled={busy} accessibilityRole="button" accessibilityLabel="Go back" className="h-[44px] w-[44px] items-center justify-center">
          <View className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"><Feather name="chevron-left" size={20} color={colors.lime} /></View>
        </Pressable>
        <View className="items-center gap-sm">
          <View className="h-[64px] w-[64px] rounded-full bg-surface-raised items-center justify-center mb-xs">
            {step === 'receipt' ? <Feather name="check-circle" size={30} color={colors.lime} /> : <MaterialCommunityIcons name={step === 'handoff' && provider === 'Apple' ? 'apple' : 'crown'} size={30} color={step === 'handoff' ? colors.text : colors.lime} />}
          </View>
          <Text accessibilityRole="header" className="font-heading text-white text-[34px] leading-[37px] uppercase text-center">{title}</Text>
          <Text className="font-body text-subtle text-[15px] leading-[22px] text-center">{description}</Text>
        </View>
        {!selected && eligible.length > 1 ? (
          <View className="gap-sm">
            <Text className="font-body text-subtle text-[14px] leading-[20px]">Choose which subscription to manage. Other subscriptions may still provide access.</Text>
            {eligible.map(item => <Pressable key={item.id} onPress={() => setSelectedId(item.id)} accessibilityRole="button" style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-surface p-[20px] gap-xs active:opacity-80">
              <Text className="font-heading text-white text-[22px] uppercase">Apple{item.plan ? ` · ${item.plan === 'annual' ? 'Annual' : 'Monthly'}` : ''}</Text>
              <Text className="font-body text-subtle text-[14px]">Current period ends: {dateLabel(item.currentPeriodEnd) ?? 'Not available'}</Text>
            </Pressable>)}
          </View>
        ) : null}
        {loading && !subscriptions ? <View accessible accessibilityLabel="Loading membership details" className="rounded-[24px] bg-surface h-[80px]" /> : null}
        {loadError ? <View className="gap-sm"><Text accessibilityRole="alert" className="font-body text-danger text-[14px] leading-[20px]">{loadError}</Text><Action label="Try again" disabled={loading || offline} onPress={() => void refresh()} outlined /></View> : null}
        {!loading && !loadError && subscriptions && !eligible.length && !selected ? <Text className="font-body text-subtle text-[14px]">No eligible subscription is available to cancel.</Text> : null}
        {selected && step === 'reason' ? <View className="gap-sm">{REASONS.map(item => (
          <Pressable key={item.value} onPress={() => setReason(item.value)} disabled={locked} accessibilityRole="radio" accessibilityLabel={item.label} accessibilityState={{ checked: reason === item.value, disabled: locked }} className={`min-h-[56px] rounded-full px-[20px] flex-row items-center justify-between active:opacity-80 ${reason === item.value ? 'bg-olive-tint' : 'bg-surface'}`}>
            <Text className={`font-body-semibold text-[15px] ${reason === item.value ? 'text-lime' : 'text-white'}`}>{item.label}</Text>
            <View className={`h-[22px] w-[22px] rounded-full border-2 items-center justify-center ${reason === item.value ? 'border-lime' : 'border-faint'}`}>{reason === item.value ? <View className="h-[10px] w-[10px] rounded-full bg-lime" /> : null}</View>
          </Pressable>
        ))}</View> : null}
        {selected && step === 'reason' ? <View className="gap-sm">
          <Text className="font-body text-subtle text-[14px]">Anything else you’d like to share? (Optional)</Text>
          <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] border border-track bg-surface p-md">
          <TextInput value={details} onChangeText={text => setDetails(text.slice(0,1000))} editable={!locked} maxLength={1000} multiline textAlignVertical="top" placeholder="Tell us more..." placeholderTextColor={colors.textDisabled} accessibilityLabel="Optional feedback" className="min-h-[180px] font-body text-white text-[15px]" />
          <Text className="font-body text-subtle text-[12px] text-right">{details.length} / 1,000</Text>
          </View>
        </View> : null}
        {selected && (step === 'handoff' || step === 'receipt') ? <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-surface p-[20px] gap-md">
          <Row label="Provider" value={provider!} />
          {selected.plan ? <Row label="Plan" value={selected.plan === 'annual' ? 'Annual' : 'Monthly'} /> : null}
          {dateLabel(selected.currentPeriodEnd) ? <Row label="Current period ends" value={dateLabel(selected.currentPeriodEnd)!} /> : null}

        </View> : null}
        {step === 'receipt' ? <Text className="font-body text-subtle text-[14px] leading-[20px]">{returnState === 'refreshed'
          ? 'Your membership has refreshed. See your verified membership status for the outcome.'
          : 'Feedback received. Cancellation is not yet confirmed. Check your provider for the latest status.'}</Text> : null}
        {step === 'receipt' && returnState === 'unknown' && !loadError ? <Action label="Try again" outlined disabled={loading || offline} onPress={() => void refresh()} /> : null}
        <MessageModal title="Subscription" message={error} />
        {offline ? <Text className="font-body text-subtle text-[14px]">Reconnect to continue with your provider.</Text> : null}
        <View className="flex-1" />
        {selected ? <View className="gap-sm">
          {step === 'reason' ? <Action primary label="Continue" disabled={!reason || !selected.canCancel || busy} onPress={continueFromReason} /> : null}
          {step === 'handoff' ? <Action label={error ? 'Retry' : `Continue to ${provider}`} disabled={busy || offline} loading={activeAction === 'save'} loadingLabel="Processing…" onPress={() => void handoff(true)} /> : null}
          {error && step === 'handoff' ? <Action outlined label="Continue without saving feedback" disabled={busy || offline} loading={activeAction === 'skip'} loadingLabel="Opening…" onPress={() => void handoff(false)} /> : null}
          {step === 'receipt' && error ? <Action label={`Continue to ${provider}`} disabled={busy || offline} loading={activeAction === 'skip'} loadingLabel="Opening…" onPress={() => void handoff(false)} /> : null}
          {step === 'receipt' ? <Action outlined label="Done" disabled={busy} onPress={onClose} /> : null}
        </View> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
export function isScheduledAppleMembership(item: MembershipSubscription | undefined): boolean {
  return Boolean(item && item.provider === 'apple' && item.canCancel
    && ['active', 'trialing', 'grace_period'].includes(item.status)
    && Date.parse(item.currentPeriodEnd ?? '') > Date.now()
    && item.cancellation.state === 'scheduled');
}

export function CancellationScheduled({ subscription, busy, offline, error, onBack, onManage }: {
  subscription: MembershipSubscription; busy: boolean; offline: boolean; error: string | null;
  onBack(): void; onManage(): void;
}) {
  if (!isScheduledAppleMembership(subscription)) return null;
  const end = dateLabel(subscription.cancellation.end);
  const covered = end && Date.parse(subscription.currentPeriodEnd ?? '') >= Date.parse(subscription.cancellation.end ?? '');
  return <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-dark">
    <ScrollView contentContainerClassName="flex-grow px-[20px] pt-sm pb-lg gap-[16px]">
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back" className="h-[44px] w-[44px] items-center justify-center">
        <View className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"><Feather name="chevron-left" size={20} color={colors.lime} /></View>
      </Pressable>
      <View className="items-center gap-sm">
        <View className="h-[64px] w-[64px] rounded-full bg-olive-tint items-center justify-center mb-xs"><MaterialCommunityIcons name="crown" size={30} color={colors.lime} /></View>
        <Text accessibilityRole="header" className="font-heading text-white text-[34px] leading-[37px] uppercase text-center">{'Cancellation\nScheduled'}</Text>
        <Text className="font-body text-subtle text-[15px] leading-[22px] text-center">{end ? `Your Apple subscription is set to end on ${end}.` : 'Apple has confirmed that cancellation is scheduled.'}</Text>
      </View>
      <View style={{ borderCurve: 'continuous' }} className="rounded-[20px] bg-olive-tint p-md flex-row gap-sm items-center">
        <Feather name="info" size={20} color={colors.lime} />
        <Text className="flex-1 font-body text-white text-[14px] leading-[20px]">{covered ? 'You’ll keep full access until this date.' : 'Your access follows your verified membership status.'}</Text>
      </View>
      <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-surface p-[20px] gap-md">
        <View className="flex-row items-center gap-sm"><MaterialCommunityIcons name="apple" size={20} color={colors.lime} /><View className="flex-1"><Row label="Provider" value="Apple" /></View></View>
        {end ? <View className="flex-row items-center gap-sm"><Feather name="calendar" size={18} color={colors.lime} /><View className="flex-1"><Row label="Access ends" value={end} /></View></View> : null}
      </View>
      <MessageModal title="Subscription" message={error} />
      <View className="flex-1" />
      <Pressable onPress={onManage} disabled={busy || offline} accessibilityRole="button" accessibilityLabel="Manage subscription"
        accessibilityState={{ disabled: busy || offline, busy }} className={`min-h-[52px] rounded-full bg-surface-raised px-lg flex-row items-center justify-center gap-sm ${busy || offline ? 'opacity-50' : 'active:opacity-80'}`}>
        <Text className="font-heading-bold text-white text-[15px] tracking-[2px] uppercase">{busy ? 'Opening…' : 'Manage subscription'}</Text>
        {busy ? <ButtonLoadingLine color={colors.text} /> : null}
        <Feather name="external-link" size={17} color={colors.textSecondary} />
      </Pressable>
    </ScrollView>
  </SafeAreaView>;
}

function Action({ primary = false, label, onPress, disabled = false, outlined = false, loading = false, loadingLabel = 'Please wait…' }: { primary?: boolean; label: string; onPress(): void; disabled?: boolean; outlined?: boolean; loading?: boolean; loadingLabel?: string }) {
  return <Pressable onPress={onPress} disabled={disabled || loading} accessibilityRole="button" accessibilityLabel={loading ? loadingLabel : label} accessibilityState={{ disabled: disabled || loading, busy: loading }} className={`min-h-[52px] rounded-full px-lg items-center justify-center ${primary ? 'bg-lime' : outlined ? 'bg-surface-raised' : 'border border-danger bg-danger-tint'} ${disabled && !loading ? 'opacity-50' : 'active:opacity-80'}`}><Text className={`text-center font-heading-bold text-[15px] tracking-[2px] uppercase ${primary ? 'text-dark' : outlined ? 'text-white' : 'text-danger'}`}>{loading ? loadingLabel : label}</Text>{loading ? <ButtonLoadingLine color={primary ? colors.dark : outlined ? colors.text : colors.danger} /> : null}</Pressable>;
}
function Row({ label, value }: { label: string; value: string }) { return <View className="flex-row justify-between gap-md"><Text className="font-body text-subtle text-[14px]">{label}</Text><Text selectable className="font-body-semibold text-white text-[15px] flex-1 text-right">{value}</Text></View>; }
function dateLabel(value: string | null) { if (!value || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null; const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null; }

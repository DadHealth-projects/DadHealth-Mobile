import MessageModal from '../../components/ui/MessageModal';
import ButtonLoadingLine from '../../components/ui/ButtonLoadingLine';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useAuth } from '../../contexts/AuthContext';
import Notice from '../../components/ui/Notice';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import {
  readCommunityBlocks,
  subscribeCommunityModeration,
  unblockCommunity,
  type BlockedAccount,
} from '../../lib/communityModeration';
export default function BlockedAccountsScreen() {
  const navigation = useNavigation();
  const { user } = useAuth(); const owner = user?.id;
  const current = useRef(owner); current.current = owner;
  const [view, setView] = useState<{owner?: string; rows: BlockedAccount[]; error: string | null; loaded: boolean}>({ rows: [], error: null, loaded: false });
  const [busy, setBusy] = useState<string | null>(null); const lock = useRef(false); const sequence = useRef(0); const mutation = useRef(0);
  useEffect(() => { sequence.current++; mutation.current++; lock.current = false; setBusy(null); }, [owner]);
  useFocusEffect(useCallback(() => {
    let alive = true;

    async function refresh() {
      const request = ++sequence.current;
      if (!owner) {
        setView({ rows: [], error: null, loaded: true });
        return;
      }
      try {
        const rows = await readCommunityBlocks(owner);
        if (alive && request === sequence.current && current.current === owner) {
          setView({ owner, rows, error: null, loaded: true });
        }
      } catch {
        if (alive && request === sequence.current && current.current === owner) {
          setView(v => ({
            owner,
            rows: v.owner === owner ? v.rows : [],
            loaded: true,
            error: 'We couldn’t load your blocked accounts.',
          }));
        }
      }
    }

    const unsubscribe = subscribeCommunityModeration((changedOwner, ready) => {
      if (ready && changedOwner === owner && current.current === owner) {
        void refresh();
      }
    });
    void refresh();
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [owner]));
  async function unblock(id: string) {
    if (!owner || lock.current) return; lock.current = true; sequence.current++; const operation = ++mutation.current; setBusy(id);
    try { await unblockCommunity(owner, id); sequence.current++; if (current.current === owner && operation === mutation.current) setView(v => ({ ...v, rows: v.rows.filter(row => row.id !== id), error: null })); }
    catch { if (current.current === owner && operation === mutation.current) setView(v => ({ ...v, error: 'We couldn’t confirm this change.' })); }
    finally { if (current.current === owner && operation === mutation.current) { lock.current = false; setBusy(null); } }
  }
  const rows = view.owner === owner ? view.rows : [];
  return <StackScreen header={<StackHeader title="Blocked accounts" meta="Settings"
    subtitle="Blocked accounts are labelled privately to protect anonymous authors. Unblocking makes their content visible again."
    onBack={() => navigation.goBack()} />}>
    {view.owner === owner && view.error ? (
      rows.length ? <MessageModal title="Blocked accounts" message={view.error} onDismissed={() => setView(v => v === view ? { ...v, error: null } : v)} />
      : <Notice tone="error" message={view.error} />
    ) : null}
    {view.owner === owner && view.loaded && !view.error && !rows.length ? <Notice icon="check-circle" message="No blocked accounts." /> : null}
    {rows.length ? <Surface className="py-xs">
      {rows.map((row, index) => <View key={row.id} className={`min-h-[64px] flex-row flex-wrap items-center justify-between gap-md py-[12px] ${index ? 'border-t border-track' : ''}`}>
        <View className="flex-1 gap-[2px]">
          <Text className="font-heading text-white text-[20px] leading-[24px] uppercase">{row.label}</Text>
          <Text className="font-body text-subtle text-[14px]">{new Date(row.createdAt).toLocaleDateString()}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Unblock ${row.label}`} accessibilityState={{ disabled: busy !== null, busy: busy === row.id }}
          disabled={busy !== null} onPress={() => void unblock(row.id)} style={{ opacity: busy !== null && busy !== row.id ? 0.5 : 1 }}
          className="min-h-[44px] justify-center rounded-full bg-surface-raised px-md active:opacity-75">
          <Text className="font-heading-bold text-white text-[14px] tracking-[1.5px] uppercase">{busy === row.id ? 'Unblocking…' : 'Unblock'}</Text>
          {busy === row.id ? <ButtonLoadingLine color="#FFFFFF" /> : null}
        </Pressable>
      </View>)}
    </Surface> : null}
  </StackScreen>;
}

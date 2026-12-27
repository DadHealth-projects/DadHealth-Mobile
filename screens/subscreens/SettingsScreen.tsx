import React, { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native';

import ListRow from '../../components/ui/ListRow';
import SectionLabel from '../../components/ui/SectionLabel';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { useAuth } from '../../contexts/AuthContext';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import AccountPrivacySheet from '../../components/settings/AccountPrivacySheet';
import type { PrivacyKind } from '../../lib/accountPrivacy';
import { readWeightUnit } from '../../lib/weightPreferences';
import type { WeightUnit } from '../../lib/weightUnits';

export default function SettingsScreen({ membershipRecovery = false }: { membershipRecovery?: boolean } = {}) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { session, signOut } = useAuth();
  const userId = session?.user.id;
  const [preference, setPreference] = useState<{
    owner: string;
    unit: WeightUnit;
  } | null>(null);

  const weightUnit = preference?.owner === userId
    ? preference?.unit : null;

  useFocusEffect(useCallback(() => {
    let active = true;

    if (userId && !membershipRecovery) {
      void readWeightUnit(userId)
        .then(unit => {
          if (active) setPreference({ owner: userId, unit });
        })
        .catch(() => {});
    }

    return () => { active = false; };
  }, [userId, membershipRecovery]));

  const [privacyKind, setPrivacyKind] = useState<PrivacyKind | null>(null);

  const confirmSignOut = useCallback(() => {
    Alert.alert('Sign out?', 'You will need to log in again to access your account.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  }, [signOut]);

  return (
    <StackScreen
      header={<StackHeader title="Settings" subtitle="Your preferences" onBack={navigation.canGoBack() ? () => { if (navigation.canGoBack()) navigation.goBack(); } : undefined} />}
      overlay={<AccountPrivacySheet key={`${session?.user.id ?? 'signed-out'}:${privacyKind}`} owner={session?.user.id} kind={session ? privacyKind : null} onClose={() => setPrivacyKind(null)} />}
    >
      <Surface className="py-xs">
        {!membershipRecovery ? <>
        <ListRow icon="user" title="Account" onPress={() => navigation.navigate('Profile')} />
        <ListRow divided icon="bell" title="Push notifications" onPress={() => navigation.navigate('NotificationSettings')} />
        <ListRow divided icon="slash" title="Blocked accounts" onPress={() => navigation.navigate('BlockedAccounts')} />
        </> : null}
        <ListRow divided icon="lock" title="Privacy & security" onPress={() => navigation.navigate(membershipRecovery ? 'RecoveryPrivacy' : 'PrivacySecurity')} />
        <ListRow divided icon="heart" title="Health permissions" onPress={() => navigation.navigate(membershipRecovery ? 'RecoveryHealth' : 'HealthPermissions')} />
        {!membershipRecovery ? <>
        {session ? (
          <ListRow
            divided
            icon="sliders"
            title="Weight unit"
            value={weightUnit ?? undefined}
            onPress={() => navigation.navigate('WeightUnit')}
          />
        ) : null}
        <ListRow divided icon="moon" title="Appearance" value="Future" disabled />
        </> : null}
        <ListRow divided icon="file-text" title="Terms & privacy" onPress={() => navigation.navigate(membershipRecovery ? 'RecoveryTerms' : 'TermsPrivacy')} />
      </Surface>



      {session ? (
        <Surface className="pb-xs">
          <SectionLabel>Your data</SectionLabel>
          <ListRow icon="download" title="Export my data" detail="Email a copy of your saved Dad Health information." onPress={() => setPrivacyKind('export')} />
          <ListRow divided tone="destructive" icon="trash-2" title="Delete my account" detail="Permanently remove your account and personal information." onPress={() => setPrivacyKind('delete')} />
        </Surface>
      ) : null}


    {session ? (
        <Surface className="py-xs">
          <ListRow tone="destructive" icon="log-out" title="Sign out" onPress={confirmSignOut} />
        </Surface>
      ) : null}
    </StackScreen>
  );
}

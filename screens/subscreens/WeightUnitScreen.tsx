import React, { useEffect, useRef, useState } from 'react';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import ListRow from '../../components/ui/ListRow';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import Notice from '../../components/ui/Notice';
import PillButton from '../../components/ui/PillButton';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import { useAuth } from '../../contexts/AuthContext';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import InlineFormError, { type FormMessage } from '../../components/InlineFormError';
import { readWeightUnit, saveWeightUnit } from '../../lib/weightPreferences';
import { notifyHealthDataChanged } from '../../lib/healthDataChanges';
import {
  WEIGHT_UNITS,
  WEIGHT_UNIT_LABELS,
  type WeightUnit,
} from '../../lib/weightUnits';


export default function WeightUnitScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();

  return (
    <StackScreen
      header={
        <StackHeader
          title="Weight unit"
          subtitle="Choose how your weight is displayed."
          onBack={() => navigation.goBack()}
        />
      }
    >
      {user ? (
        <WeightUnitPreference key={user.id} userId={user.id} />
      ) : (
        <PillButton
          label="Log in"
          onPress={() => navigation.navigate('Login')}
        />
      )}
    </StackScreen>
  );
}

function WeightUnitPreference({ userId }: { userId: string }) {
  const { isOffline } = useNetworkStatus();
  const [unit, setUnit] = useState<WeightUnit | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FormMessage>(null);
  const [retry, setRetry] = useState(0);

  const mounted = useRef(false);
  const writeLock = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;

    if (isOffline) {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);

    void readWeightUnit(userId)
      .then(value => {
        if (!active) return;
        setUnit(value);
        setError(null);
      })
      .catch(() => {
        if (active) {
          setError({ inline: 'Could not load your weight unit. Please try again.' });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [userId, isOffline, retry]);

  const selectUnit = async (value: WeightUnit) => {
    if (!mounted.current || isOffline || loading
        || writeLock.current || unit === null) return;

    if (value === unit) {
      return;
    }

    writeLock.current = true;
    setSaving(true);
    setError(null);

    try {
      const saved = await saveWeightUnit(userId, value);
      notifyHealthDataChanged(userId);

      if (!mounted.current) return;

      setUnit(saved);
    } catch {
      if (mounted.current) {
        setError('Could not confirm your weight unit. Please try again.');
      }
    } finally {
      writeLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <>
      {unit !== null ? (
        <Surface className="py-xs">
          {WEIGHT_UNITS.map((value, index) => (
            <ListRow
              key={value}
              divided={index > 0}
              icon={unit === value ? 'check-circle' : 'circle'}
              title={WEIGHT_UNIT_LABELS[value]}
              value={unit === value ? 'Selected' : undefined}
              disabled={saving || loading || isOffline}
              onPress={() => void selectUnit(value)}
            />
          ))}
        </Surface>
      ) : null}

      {loading ? <SkeletonBlock height={180} radius={24} /> : null}

      {isOffline ? (
        <Notice message="Connect to the internet to change your weight unit." />
      ) : null}

      <InlineFormError modalTitle="Weight unit" message={error} />

      {!loading && !isOffline && unit === null ? (
        <PillButton
          variant="secondary"
          label="Try again"
          onPress={() => setRetry(value => value + 1)}
        />
      ) : null}
    </>
  );
}

import { supabase } from './supabase';
import { isWeightUnit, type WeightUnit } from './weightUnits';

export async function readWeightUnit(
  userId: string,
): Promise<WeightUnit> {
  const { data, error } = await supabase
    .from('user_profile')
    .select('weight_unit')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;

  if (!data || !isWeightUnit(data.weight_unit)) {
    throw new Error('weight_preference_unavailable');
  }

  return data.weight_unit;
}

export async function saveWeightUnit(
  userId: string,
  unit: WeightUnit,
): Promise<WeightUnit> {
  if (!isWeightUnit(unit)) {
    throw new Error('invalid_weight_unit');
  }

  const { data, error } = await supabase
    .from('user_profile')
    .update({ weight_unit: unit })
    .eq('user_id', userId)
    .select('user_id,weight_unit')
    .single();

  if (error) throw error;

  if (data?.user_id !== userId || data.weight_unit !== unit) {
    throw new Error('weight_preference_unconfirmed');
  }

  return data.weight_unit;
}

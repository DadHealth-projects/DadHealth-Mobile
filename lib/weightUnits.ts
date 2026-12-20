export type WeightUnit = 'kg' | 'lb' | 'st';

export const WEIGHT_UNITS: readonly WeightUnit[] = ['kg', 'lb', 'st'];

export const WEIGHT_UNIT_LABELS: Record<WeightUnit, string> = {
  kg: 'Kilograms (kg)',
  lb: 'Pounds (lb)',
  st: 'Stone and pounds (st/lb)',
};

const KG_PER_POUND = 0.45359237;
const POUNDS_PER_STONE = 14;

export function isWeightUnit(value: unknown): value is WeightUnit {
  return value === 'kg' || value === 'lb' || value === 'st';
}

export function weightToKg(value: number, unit: WeightUnit): number {
  if (unit === 'lb') return value * KG_PER_POUND;
  if (unit === 'st') return value * POUNDS_PER_STONE * KG_PER_POUND;
  return value;
}

export function weightFromKg(kg: number, unit: WeightUnit): number {
  if (unit === 'lb') return kg / KG_PER_POUND;
  if (unit === 'st') return kg / KG_PER_POUND / POUNDS_PER_STONE;
  return kg;
}

export function formatWeight(kg: number, unit: WeightUnit): string {
  if (unit === 'st') {
    const totalTenths = Math.round(weightFromKg(kg, 'lb') * 10);
    const stones = Math.floor(totalTenths / 140);
    const pounds = (totalTenths % 140) / 10;
    return `${stones} st ${pounds.toFixed(1)} lb`;
  }

  return `${weightFromKg(kg, unit).toFixed(1)} ${unit}`;
}


export function weightInputFields(
  kg: number,
  unit: WeightUnit,
): { weight: string; pounds: string } {
  if (unit === 'st') {
    const tenths = Math.round(weightFromKg(kg, 'lb') * 10);

    return {
      weight: String(Math.floor(tenths / 140)),
      pounds: ((tenths % 140) / 10).toFixed(1),
    };
  }

  return {
    weight: weightFromKg(kg, unit).toFixed(1),
    pounds: '',
  };
}

function parseNonNegative(value: string): number | null {
  const text = value.trim().replace(',', '.');

  if (!/^[0-9]+(?:[.][0-9]+)?$/.test(text)) return null;

  const number = Number(text);

  return Number.isFinite(number) && number >= 0
    ? number : null;
}

export function parseWeightInput(
  weight: string,
  pounds: string,
  unit: WeightUnit,
): number | null {
  const value = parseNonNegative(weight);

  if (value === null) return null;

  let kg: number;

  if (unit === 'st') {
    const extra = parseNonNegative(pounds);

    if (!Number.isInteger(value)
        || extra === null || extra >= 14) {
      return null;
    }

    kg = weightToKg(value * 14 + extra, 'lb');
  } else {
    kg = weightToKg(value, unit);
  }

  return Number.isFinite(kg) && kg > 0 ? kg : null;
}

export function formatWeightChange(
  latestKg: number,
  previousKg: number,
  unit: WeightUnit,
): string {
  const displayUnit = unit === 'st' ? 'lb' : unit;
  const latest = Math.round(weightFromKg(latestKg, displayUnit) * 10);
  const previous = Math.round(weightFromKg(previousKg, displayUnit) * 10);
  const difference = latest - previous;

  if (difference === 0) return 'No change';

  const direction = difference > 0 ? '↑' : '↓';
  const magnitude = (Math.abs(difference) / 10).toFixed(1);

  return `${direction} ${magnitude} ${displayUnit}`;
}

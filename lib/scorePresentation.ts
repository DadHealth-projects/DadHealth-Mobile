export const DAILY_HEALTH_V4_MODEL = 'daily_health_70_30_95_v4';
export const DAILY_HEALTH_V5_MODEL = 'daily_health_70_30_95_v5';

export function isDailyHealthV5(model?: string | null): boolean {
  return model === DAILY_HEALTH_V5_MODEL || Boolean(model?.startsWith(DAILY_HEALTH_V5_MODEL + ':'));
}

export type ScoreBand =
  | 'Room to improve'
  | 'OK'
  | 'Better'
  | 'Good'
  | 'Great'
  | 'Excellent';

export function isDailyHealthV4(model?: string | null): boolean {
  return model === DAILY_HEALTH_V4_MODEL ||
    (typeof model === 'string' &&
      model.startsWith(DAILY_HEALTH_V4_MODEL + ':'));
}

export function getScoreMaximum(model?: string | null): 95 | 100 {
  return isDailyHealthV4(model) || isDailyHealthV5(model) ? 95 : 100;
}

export function getScoreBand(
  score: number | null | undefined
): ScoreBand | null {
  if (score == null || !Number.isFinite(score) || score < 0 || score > 95) {
    return null;
  }

  const displayed = Math.round(score);

  if (displayed >= 90) return 'Excellent';
  if (displayed >= 80) return 'Great';
  if (displayed >= 70) return 'Good';
  if (displayed >= 60) return 'Better';
  if (displayed >= 50) return 'OK';

  return 'Room to improve';
}

export function getScoreProgress(
  score: number | null | undefined,
  model?: string | null
): number {
  if (score == null || !Number.isFinite(score)) return 0;

  return Math.max(
    0,
    Math.min(100, score / getScoreMaximum(model) * 100)
  );
}

export type ImportedWorkout = {
  native_record_id: string;
  activity_type: string;
  started_at: string;
  ended_at: string;
  duration_seconds: number;
};

export function normaliseWorkout(
  nativeId: unknown,
  activityType: string,
  startMs: number,
  endMs: number,
  activeMs: number,
): ImportedWorkout | null {
  if (
    typeof nativeId !== 'string' ||
    !nativeId.trim() ||
    nativeId.length > 255 ||
    !activityType.trim() ||
    activityType.length > 100 ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    !Number.isFinite(activeMs) ||
    endMs <= startMs ||
    activeMs <= 0 ||
    endMs > Date.now() + 300_000
  ) {
    return null;
  }

  const duration = Math.round(
    Math.min(activeMs, endMs - startMs) / 1000
  );

  if (duration <= 0) return null;

  return {
    native_record_id: nativeId,
    activity_type: activityType,
    started_at: new Date(startMs).toISOString(),
    ended_at: new Date(endMs).toISOString(),
    duration_seconds: duration,
  };
}

export function uniqueNativeWorkouts(
  workouts: ImportedWorkout[],
): ImportedWorkout[] {
  const byId = new Map<string, ImportedWorkout>();

  for (const workout of workouts) {
    byId.set(workout.native_record_id, workout);
  }

  return Array.from(byId.values());
}

// Activity codes from the installed native SDK definitions.
const APPLE_ACTIVITY_NAMES: Readonly<Record<number, string>> = {
  1: 'American football',
  2: 'Archery',
  3: 'Australian football',
  4: 'Badminton',
  5: 'Baseball',
  6: 'Basketball',
  7: 'Bowling',
  8: 'Boxing',
  9: 'Climbing',
  10: 'Cricket',
  11: 'Cross training',
  12: 'Curling',
  13: 'Cycling',
  14: 'Dance',
  15: 'Dance inspired training',
  16: 'Elliptical',
  17: 'Equestrian sports',
  18: 'Fencing',
  19: 'Fishing',
  20: 'Strength training',
  21: 'Golf',
  22: 'Gymnastics',
  23: 'Handball',
  24: 'Hiking',
  25: 'Hockey',
  26: 'Hunting',
  27: 'Lacrosse',
  28: 'Martial arts',
  29: 'Mind and body',
  30: 'Mixed metabolic cardio training',
  31: 'Paddle sports',
  32: 'Play',
  33: 'Preparation and recovery',
  34: 'Racquetball',
  35: 'Rowing',
  36: 'Rugby',
  37: 'Running',
  38: 'Sailing',
  39: 'Skating sports',
  40: 'Snow sports',
  41: 'Soccer',
  42: 'Softball',
  43: 'Squash',
  44: 'Stair climbing',
  45: 'Surfing sports',
  46: 'Swimming',
  47: 'Table tennis',
  48: 'Tennis',
  49: 'Track and field',
  50: 'Strength training',
  51: 'Volleyball',
  52: 'Walking',
  53: 'Water fitness',
  54: 'Water polo',
  55: 'Water sports',
  56: 'Wrestling',
  57: 'Yoga',
  58: 'Barre',
  59: 'Core training',
  60: 'Cross country skiing',
  61: 'Downhill skiing',
  62: 'Flexibility',
  63: 'HIIT',
  64: 'Jump rope',
  65: 'Kickboxing',
  66: 'Pilates',
  67: 'Snowboarding',
  68: 'Stairs',
  69: 'Step training',
  70: 'Wheelchair walk pace',
  71: 'Wheelchair run pace',
  72: 'Tai chi',
  73: 'Mixed cardio',
  74: 'Hand cycling',
  75: 'Disc sports',
  76: 'Fitness gaming',
  77: 'Cardio dance',
  78: 'Social dance',
  79: 'Pickleball',
  80: 'Cooldown',
  82: 'Swim bike run',
  83: 'Transition',
  84: 'Underwater diving',
  3000: 'Other workout',
};

const ANDROID_ACTIVITY_NAMES: Readonly<Record<number, string>> = {
  0: 'Other workout',
  1: 'Back extension',
  2: 'Badminton',
  3: 'Barbell shoulder press',
  4: 'Baseball',
  5: 'Basketball',
  6: 'Bench press',
  7: 'Bench sit up',
  8: 'Cycling',
  9: 'Stationary cycling',
  10: 'Boot camp',
  11: 'Boxing',
  12: 'Burpee',
  13: 'Calisthenics',
  14: 'Cricket',
  15: 'Crunch',
  16: 'Dancing',
  17: 'Deadlift',
  18: 'Dumbbell curl left arm',
  19: 'Dumbbell curl right arm',
  20: 'Dumbbell front raise',
  21: 'Dumbbell lateral raise',
  22: 'Dumbbell triceps extension left arm',
  23: 'Dumbbell triceps extension right arm',
  24: 'Dumbbell triceps extension two arm',
  25: 'Elliptical',
  26: 'Exercise class',
  27: 'Fencing',
  28: 'Football american',
  29: 'Football australian',
  30: 'Forward twist',
  31: 'Frisbee disc',
  32: 'Golf',
  33: 'Guided breathing',
  34: 'Gymnastics',
  35: 'Handball',
  36: 'HIIT',
  37: 'Hiking',
  38: 'Ice hockey',
  39: 'Ice skating',
  40: 'Jumping jack',
  41: 'Jump rope',
  42: 'Lat pull down',
  43: 'Lunge',
  44: 'Martial arts',
  46: 'Paddling',
  47: 'Paragliding',
  48: 'Pilates',
  49: 'Plank',
  50: 'Racquetball',
  51: 'Rock climbing',
  52: 'Roller hockey',
  53: 'Rowing',
  54: 'Rowing machine',
  55: 'Rugby',
  56: 'Running',
  57: 'Running treadmill',
  58: 'Sailing',
  59: 'Scuba diving',
  60: 'Skating',
  61: 'Skiing',
  62: 'Snowboarding',
  63: 'Snowshoeing',
  64: 'Soccer',
  65: 'Softball',
  66: 'Squash',
  67: 'Squat',
  68: 'Stair climbing',
  69: 'Stair climbing machine',
  70: 'Strength training',
  71: 'Stretching',
  72: 'Surfing',
  73: 'Swimming open water',
  74: 'Swimming pool',
  75: 'Table tennis',
  76: 'Tennis',
  77: 'Upper twist',
  78: 'Volleyball',
  79: 'Walking',
  80: 'Water polo',
  81: 'Strength training',
  82: 'Wheelchair',
  83: 'Yoga',
};

export function workoutActivityName(
  provider: 'apple_health' | 'health_connect',
  activityType: unknown,
): string {
  if (typeof activityType !== 'number') return 'Workout';

  const names = provider === 'apple_health'
    ? APPLE_ACTIVITY_NAMES
    : ANDROID_ACTIVITY_NAMES;

  return names[activityType] ?? 'Workout';
}

export type StoredImportedWorkout = ImportedWorkout & {
  provider: 'apple_health' | 'health_connect';
};

const DUPLICATE_TOLERANCE_MS = 30_000;

function isDuplicateWorkout(
  a: StoredImportedWorkout,
  b: StoredImportedWorkout,
): boolean {
  if (
    a.activity_type !== b.activity_type ||
    a.activity_type === 'Workout' ||
    a.activity_type === 'Other workout'
  ) {
    return false;
  }

  return (
    Math.abs(
      Date.parse(a.started_at) - Date.parse(b.started_at)
    ) <= DUPLICATE_TOLERANCE_MS &&
    Math.abs(
      Date.parse(a.ended_at) - Date.parse(b.ended_at)
    ) <= DUPLICATE_TOLERANCE_MS &&
    Math.abs(
      a.duration_seconds - b.duration_seconds
    ) <= DUPLICATE_TOLERANCE_MS / 1000
  );
}

/**
 * Consolidate likely duplicate recordings for display only.
 * Keep original stored records and scoring intervals unchanged.
 */
export function deduplicateImportedWorkouts(
  workouts: StoredImportedWorkout[],
): StoredImportedWorkout[] {
  const sorted = [...workouts].sort(
    (a, b) =>
      Date.parse(a.started_at) - Date.parse(b.started_at) ||
      a.provider.localeCompare(b.provider) ||
      a.native_record_id.localeCompare(b.native_record_id)
  );

  const unique: StoredImportedWorkout[] = [];

  for (const workout of sorted) {
    const duplicate = unique.some(existing =>
      (
        existing.provider === workout.provider &&
        existing.native_record_id === workout.native_record_id
      ) || isDuplicateWorkout(existing, workout)
    );

    if (!duplicate) unique.push(workout);
  }

  return unique.reverse();
}

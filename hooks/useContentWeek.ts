import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { londonWeekStart, nextLondonMonday } from '../lib/calendarWeek';

export function useContentWeek() {
  const [week, setWeek] = useState(() => londonWeekStart());
  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      const now = new Date();
      setWeek(londonWeekStart(now));
      timer = setTimeout(schedule, nextLondonMonday(now) - now.getTime());
    };
    schedule();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') schedule();
      else clearTimeout(timer);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []));
  return week;
}

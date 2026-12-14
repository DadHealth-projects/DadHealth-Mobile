import React, { memo } from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import SectionLabel from '../ui/SectionLabel';
import Surface from '../ui/Surface';
import { dashboardIcon } from '../../lib/dashboardIcons';
import type { Reminder } from '../../hooks/useDashboard';
import { colors } from '../../theme';

type RemindersListProps = {
  /** Already capped to the web's 5 by the caller. */
  reminders: Reminder[];
};

/** Web "SMART REMINDERS" list — icon comes from `reminder.type`. */
function RemindersList({ reminders }: RemindersListProps) {
  return (
    <Surface className="gap-xs">
      <SectionLabel>Smart reminders</SectionLabel>
      {reminders.length === 0 ? (
        <Text className="font-body text-subtle text-[14px]">No reminders yet</Text>
      ) : (
        reminders.map((reminder, index) => (
          <View key={reminder.id} className={`min-h-[52px] flex-row items-center gap-md py-sm ${index ? 'border-t border-track' : ''}`}>
            <Feather name={dashboardIcon(reminder.type ?? 'bell')} size={19} color={colors.lime} />
            <Text className="flex-1 font-body text-white text-[15px] leading-[21px]">
              {reminder.text}
            </Text>
            {reminder.time ? (
              <Text className="font-heading-bold text-subtle text-[13px] tracking-[1px] uppercase">
                {reminder.time.slice(0, 5)}
              </Text>
            ) : null}
          </View>
        ))
      )}
    </Surface>
  );
}

export default memo(RemindersList);

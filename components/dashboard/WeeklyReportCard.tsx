import React, { memo } from 'react';
import { View } from 'react-native';
import ListRow from '../ui/ListRow';
import { reportDates, type SavedWeeklyReport } from '../../lib/weeklyReport';

/** Entry to the saved weekly report, as a row in Today's "This week" group. */
function WeeklyReportCard({ report, onOpen }: {
  report: SavedWeeklyReport | null;
  onOpen: () => void;
}) {
  return <View>
    <ListRow
      icon="file-text"
      title="Your weekly report"
      detail={report
        ? `${reportDates(report.weekStart, report.weekEndExclusive)} · View your week`
        : 'View your weekly summary'}
      onPress={onOpen}
      accessibilityLabel="Open your weekly report"
    />
  </View>;
}
export default memo(WeeklyReportCard);

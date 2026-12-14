import React, { memo } from 'react';
import { Feather } from '@expo/vector-icons';

import ListRow from '../ui/ListRow';

export type SupportingTool = {
  key: string;
  icon: keyof typeof Feather.glyphMap;
  title: string;
  detail: string;
  onPress: () => void;
};

/** Cook Together and the Bond suggestion, as rows in Today's "This week" group. */
function SupportingTools({ tools }: { tools: SupportingTool[] }) {
  return (
    <>
      {tools.map((tool) => (
        <ListRow
          key={tool.key}
          divided
          icon={tool.icon}
          title={tool.title}
          detail={tool.detail}
          onPress={tool.onPress}
        />
      ))}
    </>
  );
}

export default memo(SupportingTools);

import React, { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { getScoreProgress } from '../../lib/scorePresentation';
import { colors, pillarColors } from '../../theme';

export type RingPillar = 'mind' | 'body' | 'bond';

/** Outer to inner, matching the approved mockups. */
const RING_ORDER: RingPillar[] = ['mind', 'body', 'bond'];

type ScoreRingsProps = {
  size: number;
  /** A null score still draws its empty track. */
  values: Record<RingPillar, number | null>;
  highlight?: RingPillar;
  scoreModelVersion?: string | null;
  children?: React.ReactNode;
};

/** Draw the three pillars in canonical order, with an optional tab emphasis. */
function ScoreRings({ size, values, scoreModelVersion, highlight, children }: ScoreRingsProps) {
  const stroke = size * 0.065;
  const step = stroke + size * 0.018;
  const centre = size / 2;
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {RING_ORDER.map((pillar, index) => {
          const radius = centre - stroke / 2 - step * index;
          const circumference = 2 * Math.PI * radius;
          const progress = getScoreProgress(values[pillar], scoreModelVersion);
          const colour = pillarColors[pillar];
          return (
            <React.Fragment key={pillar}>
              <Circle cx={centre} cy={centre} r={radius} stroke={colors.track} strokeWidth={stroke} fill="none" />
              {progress > 0 ? (
                <Circle
                  cx={centre}
                  cy={centre}
                  r={radius}
                  stroke={colour}
                  strokeOpacity={highlight && highlight !== pillar ? 0.4 : 1}
                  strokeWidth={stroke}
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={`${circumference} ${circumference}`}
                  strokeDashoffset={circumference * (1 - progress / 100)}
                  transform={`rotate(-90 ${centre} ${centre})`}
                />
              ) : null}
            </React.Fragment>
          );
        })}
      </Svg>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}
      >
        {children}
      </View>
    </View>
  );
}

export default memo(ScoreRings);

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
  /** Canonical pillar scores; null draws the track only, never a fake zero arc. */
  values: Record<RingPillar, number | null>;
  scoreModelVersion?: string | null;
  /** Dims the other rings so one pillar reads as selected. */
  highlight?: RingPillar;
  /** Centre content (overall score). */
  children?: React.ReactNode;
};

/** Three concentric progress rings drawn with SVG arcs and round caps. Presentation only. */
function ScoreRings({ size, values, scoreModelVersion, children }: ScoreRingsProps) {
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

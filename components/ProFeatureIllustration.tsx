import React from 'react';
import Svg, { Circle, Defs, FeGaussianBlur, Filter, G, Line, Polyline, Rect, Text } from 'react-native-svg';
import { colors } from '../theme';

export type PreviewKind = 'weight' | 'mood' | 'training';

// Decorative examples only. Never pass measurements, check-ins or workouts here.
const weight = [47, 58, 52, 78, 70, 89, 83, 103, 95];
const mood = [42, 64, 48, 80, 60, 54, 83, 98, 73, 88, 66, 92, 76, 101];
const schedule = [
  ['MON', 'Full body', '25 min'],
  ['WED', 'Cardio', '15 min'],
  ['FRI', 'Strength', '30 min'],
];

export default function ProFeatureIllustration({ kind }: { kind: PreviewKind }) {
  const filterId = `preview-${kind}`;
  return (
    <Svg width="100%" height={150} viewBox="0 0 320 150" preserveAspectRatio="none"
      accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <Filter id={filterId}>
          <FeGaussianBlur stdDeviation={kind === 'training' ? 2.4 : 2} />
        </Filter>
      </Defs>
      <G filter={`url(#${filterId})`} opacity={0.7}>
        {kind === 'training' ? schedule.map(([day, name, duration], i) => (
          <G key={day} transform={`translate(0 ${12 + 44 * i})`}>
            <Rect x={12} width={296} height={38} rx={9} fill={colors.oliveTint} />
            <Text x={24} y={24} fontSize={13} fontWeight="bold" fill={colors.lime}>{day}</Text>
            <Text x={86} y={25} fontSize={16} fontWeight="bold" fill={colors.text}>{name}</Text>
            <Text x={291} y={24} textAnchor="end" fontSize={14} fill={colors.text}>{duration}</Text>
          </G>
        )) : (
          <G>
            {[22, 57, 92, 127].map(y => (
              <Line key={y} x1={15} x2={305} y1={y} y2={y} stroke={colors.olive} strokeOpacity={0.45} strokeWidth={2} />
            ))}
            {kind === 'weight' ? (
              <G>
                <Polyline points={weight.map((y, i) => `${20 + i * 35},${y}`).join(' ')}
                  stroke={colors.lime} strokeWidth={4} strokeLinejoin="round" fill="none" />
                {weight.map((y, i) => <Circle key={i} cx={20 + i * 35} cy={y} r={5} fill={colors.text} />)}
              </G>
            ) : mood.map((height, i) => (
              <Rect key={i} x={23 + i * 20} y={127 - height} width={13} height={height} rx={6}
                fill={height >= 75 ? colors.lime : colors.olive} />
            ))}
          </G>
        )}
      </G>
    </Svg>
  );
}

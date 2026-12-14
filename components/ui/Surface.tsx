import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

type SurfaceProps = {
  /** `focus` adds the olive outline used for the one recommended action. */
  variant?: 'default' | 'focus';
  className?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/** Rings card surface: flat, rounded, no shadow. */
export default function Surface({ variant = 'default', className = '', style, children }: SurfaceProps) {
  return (
    <View
      style={[{ borderCurve: 'continuous' }, style]}
      className={`rounded-[24px] bg-surface p-[20px] ${variant === 'focus' ? 'border border-olive-tint' : ''} ${className}`}
    >
      {children}
    </View>
  );
}

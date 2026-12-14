import React from 'react';
import { Text } from 'react-native';

/** Tracked condensed label used above Rings cards (lime) or for metrics (subtle). */
export default function SectionLabel({
  children,
  tone = 'lime',
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'lime' | 'subtle';
  className?: string;
}) {
  return (
    <Text
      maxFontSizeMultiplier={1.4}
      className={`font-heading-bold text-[13px] leading-[17px] tracking-[2px] uppercase ${
        tone === 'lime' ? 'text-lime' : 'text-subtle'
      } ${className}`}
    >
      {children}
    </Text>
  );
}

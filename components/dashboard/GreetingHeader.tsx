import React, { memo } from 'react';
import { Text } from 'react-native';

type GreetingHeaderProps = {
  name: string;
};

export function getGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 17) return 'Afternoon';
  return 'Evening';
}

/** Today's opener, typeset as the Rings mockup headline ("Morning, Jamie."). */
function GreetingHeader({ name }: GreetingHeaderProps) {
  return (
    <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
      {getGreeting()}, {name}.
    </Text>
  );
}

export default memo(GreetingHeader);

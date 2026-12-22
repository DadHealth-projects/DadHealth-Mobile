import React, { createContext, useContext } from 'react';
import useOnboardingProgress, {
  type OnboardingProgress,
} from '../hooks/useOnboardingProgress';

const ProgressContext = createContext<OnboardingProgress | null>(null);

export function OnboardingProgressProvider({
  owner,
  children,
}: {
  owner?: string;
  children: React.ReactNode;
}) {
  const progress = useOnboardingProgress(owner);
  return (
    <ProgressContext.Provider value={progress}>
      {children}
    </ProgressContext.Provider>
  );
}

export function useSharedOnboardingProgress() {
  const progress = useContext(ProgressContext);
  if (!progress) {
    throw new Error('Missing onboarding progress provider');
  }
  return progress;
}

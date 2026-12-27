import React, { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSharedOnboardingProgress } from '../../contexts/OnboardingProgressContext';
import CrisisSupportSheet from '../../components/CrisisSupportSheet';
import MindQuickFixes from '../../components/mind/MindQuickFixes';
import PillButton from '../../components/ui/PillButton';
import WelcomeScreen from './WelcomeScreen';
import OnboardingGoalsScreen from './OnboardingGoalsScreen';
import OnboardingCustodyScreen from './OnboardingCustodyScreen';
import OnboardingPlanScreen from './OnboardingPlanScreen';

export default function OnboardingFlowScreen() {
  const progress = useSharedOnboardingProgress();
  const purchaseRecovery = useRef(false);
  const [step, setStep] = useState(1);
  const [urgent, setUrgent] = useState(false);
  const [quickFixes, setQuickFixes] = useState(false);
  const [support, setSupport] = useState(false);

  // Keep the payment component mounted when opening free support.
  // Questionnaire navigation is local state, never native stack push/pop.
  const page = step === 1 ? (
    <WelcomeScreen onContinue={() => setStep(2)} />
  ) : step === 2 ? (
    <OnboardingGoalsScreen progress={progress} onContinue={() => setStep(3)} onBack={() => setStep(1)} />
  ) : (
    <OnboardingCustodyScreen progress={progress}
      onBack={() => setStep(step === 4 ? 3 : 2)}
      onContinue={step === 3 ? () => setStep(4) : undefined}
      renderPlan={step === 4 ? props => <OnboardingPlanScreen {...props} purchaseRecovery={purchaseRecovery} supportOpen={support} onSupport={() => setSupport(true)} /> : undefined}
    />
  );

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-dark">
      <View style={{ flex: 1, display: support ? 'none' : 'flex' }}>{page}</View>
      {support ? (
        <SafeAreaView edges={['bottom']} className="flex-1">
          <ScrollView contentContainerClassName="px-lg pt-lg pb-lg gap-lg">
            <Text accessibilityRole="header" className="font-heading-bold text-white text-[28px]">Free support</Text>
            <PillButton label="Urgent help" variant="secondary" onPress={() => setUrgent(true)} />
            {quickFixes ? <MindQuickFixes /> : (
              <PillButton label="Quick fixes" variant="secondary" onPress={() => setQuickFixes(true)} />
            )}
            <PillButton label="Back to setup" variant="secondary" onPress={() => { setSupport(false); setQuickFixes(false); }} />
          </ScrollView>
        </SafeAreaView>
      ) : null}
      {urgent ? <CrisisSupportSheet onClose={() => setUrgent(false)} /> : null}
    </SafeAreaView>
  );
}

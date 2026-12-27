import React from 'react';
import { Alert, Linking } from 'react-native';
import MessageModal from '../ui/MessageModal';

export default function MembershipRestoredModal({ onDismissed, supportUrl }: { onDismissed: () => void; supportUrl?: string }) {
  return supportUrl ? (
    <MessageModal title="Membership unconfirmed"
      message="We couldn’t confirm your billing status. Please contact support before subscribing again to avoid paying twice."
      action={{ label: 'Contact support', onPress: () => {
        void Linking.openURL(supportUrl).catch(() => Alert.alert('Contact support', 'hello@dadhealth.co.uk'));
      } }}
      onDismissed={onDismissed} />
  ) : (
    <MessageModal success title="Membership restored"
      message="Your Dad Health membership has been successfully restored. All your features are unlocked."
      dismissLabel="Continue to app" onDismissed={onDismissed} />
  );
}

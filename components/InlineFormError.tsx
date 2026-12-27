import MessageModal from './ui/MessageModal';
import React from 'react';
import { Text, View } from 'react-native';

export type FormMessage = string | { inline: string } | null;

type InlineFormErrorProps = {
  modalTitle?: string;
  message?: FormMessage;
  onDismissed?: () => void;
  /** `lime` inverts the colours for the lime check-in surface. */
  surface?: 'dark' | 'lime';
  className?: string;
};

/** Keep field validation and persistent recovery inline. Action failures use a modal. */
export default function InlineFormError({ message, modalTitle, onDismissed, surface = 'dark', className = '' }: InlineFormErrorProps) {
  if (!message) return null;

  if (modalTitle && typeof message === 'string') {
    return <MessageModal title={modalTitle} message={message} onDismissed={onDismissed} />;
  }

  const onLime = surface === 'lime';

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      className={`border-l-2 pl-md ${onLime ? 'border-[#7F1D1D]' : 'border-[#F87171]'} ${className}`}
    >
      <Text className={`font-body text-[14px] leading-[19px] ${onLime ? 'text-[#7F1D1D]' : 'text-[#F87171]'}`}>
        {typeof message === 'string' ? message : message.inline}
      </Text>
    </View>
  );
}

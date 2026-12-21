import React from 'react';
import { Pressable } from 'react-native';
import ProFeatureLockedCard from '../ProFeatureLockedCard';

export default function GuestProPreview({ label, title, description, preview, onPress }: {
  label: string;
  title: string;
  description: string;
  preview: number;
  onPress: () => void;
}) {
  return (
    <Pressable accessible={false} onPress={onPress} className="active:opacity-80">
      <ProFeatureLockedCard eyebrow={label} title={title} description={description}
        preview={preview} previewLabel={`Locked preview of ${title}`}
        buttonLabel="Unlock" onUnlock={onPress} />
    </Pressable>
  );
}

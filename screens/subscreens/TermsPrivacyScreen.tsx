import { webUrl } from '../../lib/webUrl';
import React, { useCallback } from 'react';
import { Feather } from '@expo/vector-icons';
import { Linking } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import ListRow from '../../components/ui/ListRow';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { colors } from '../../theme';

const WEB_URL = webUrl;

const documents = [
  { label: 'Terms and conditions', path: '/terms' },
  { label: 'Privacy policy', path: '/privacy' },
  { label: 'Cookies policy', path: '/cookies' },
  { label: 'End-user licence agreement', path: '/eula' },
] as const;

export default function TermsPrivacyScreen() {
  const navigation = useNavigation();
  const openDocument = useCallback((path: string) => {
    void Linking.openURL(`${WEB_URL}${path}`);
  }, []);

  return (
    <StackScreen header={<StackHeader title="Terms & privacy" meta="Settings" onBack={() => navigation.goBack()} />}>
      <Surface className="py-xs">
        {documents.map((document, index) => (
          <ListRow
            key={document.path}
            divided={index > 0}
            icon="file-text"
            title={document.label}
            onPress={() => openDocument(document.path)}
            accessibilityLabel={`Open ${document.label}`}
            accessibilityHint="Opens in your browser"
            trailing={<Feather name="external-link" size={18} color={colors.textSecondary} />}
          />
        ))}
      </Surface>
    </StackScreen>
  );
}

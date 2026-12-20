import { Linking } from 'react-native';
import {
  getStateFromPath,
  type LinkingOptions,
} from '@react-navigation/native';

import type { AppStackParamList } from '../navigation/AppNavigator';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const routeConfig = {
  screens: {
    Tabs: {
      screens: {
        Home: {
          path: 'today',
          parse: { openScoreDetail: (value: string) => value === 'true' },
        },
      },
    },
    CommunityPostThread: 'community/:postId',
  },
};

function normalizedPath(path: string): string {
  return path
    .replace(/^dadhealth:\/\//i, '')
    .replace(/^\/+/, '');
}

function supportedDeepLinkPath(rawUrl: string): boolean {
  const path = normalizedPath(rawUrl);
  const pathname = path.split('?', 1)[0]?.replace(/\/+$/, '') ?? '';
  if (pathname === 'progress' || pathname === 'score' || pathname === 'today') return true;

  const communityMatch = pathname.match(/^community\/([^/]+)$/);
  if (!communityMatch) return false;
  try {
    return isValidCommunityPostId(decodeURIComponent(communityMatch[1]));
  } catch {
    return false;
  }
}

export function isValidCommunityPostId(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function safeStateFromPath(
  rawPath: string,
  options?: Parameters<typeof getStateFromPath>[1],
) {
  const path = normalizedPath(rawPath);
  const pathname = path.split('?', 1)[0]?.replace(/\/+$/, '') ?? '';

  if (pathname === 'auth/callback') {
    // Reserved for the in-app Google OAuth browser exchange.
    return undefined;
  }

  if (pathname === 'progress' || pathname === 'score') {
    return getStateFromPath('today?openScoreDetail=true', options);
  }

  if (pathname === 'today') return getStateFromPath('today', options);

  const communityMatch = pathname.match(/^community\/([^/]+)$/);
  if (communityMatch) {
    let postId = '';
    try {
      postId = decodeURIComponent(communityMatch[1]);
    } catch {
      return undefined;
    }
    if (!isValidCommunityPostId(postId)) return undefined;
    return getStateFromPath(`community/${postId}`, options);
  }

  // Unsupported dadhealth:// paths are intentionally ignored.
  return undefined;
}

export const deepLinkingOptions: LinkingOptions<AppStackParamList> = {
  prefixes: ['dadhealth://'],
  config: routeConfig,
  getStateFromPath: safeStateFromPath,
  getInitialURL: async () => {
    const url = await Linking.getInitialURL();
    if (!url || !supportedDeepLinkPath(url)) return null;
    return url;
  },
  subscribe: (listener) => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (!supportedDeepLinkPath(url)) return;
      listener(url);
    });
    return () => subscription.remove();
  },
};

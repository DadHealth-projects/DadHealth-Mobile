const configuredWebUrl = process.env.EXPO_PUBLIC_WEB_URL?.trim();

if (!configuredWebUrl) {
  throw new Error(
    'Dad Health configuration error: missing EXPO_PUBLIC_WEB_URL.'
  );
}

export const webUrl = configuredWebUrl
  .replace(/^https:\/\/dadhealth\.co\.uk(?=\/|$)/, 'https://www.dadhealth.co.uk')
  .replace(/\/+$/, '');

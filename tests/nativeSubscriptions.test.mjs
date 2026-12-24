import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const source = (path) => readFile(new URL(path, root), 'utf8');

test('native billing plugin and store identifiers are configured without changing the app identifier', async () => {
  const [appConfig, env] = await Promise.all([source('app.json'), source('.env.example')]);
  const app = JSON.parse(appConfig).expo;
  assert.equal(app.ios.bundleIdentifier, 'co.uk.dadhealth');
  assert.equal(app.android.package, 'co.uk.dadhealth');
  assert.ok(app.plugins.some((plugin) => plugin === 'react-native-iap'));
  for (const name of [
    'EXPO_PUBLIC_APPLE_IAP_PRO_MONTHLY_PRODUCT_ID',
    'EXPO_PUBLIC_APPLE_IAP_PRO_ANNUAL_PRODUCT_ID',
    'EXPO_PUBLIC_GOOGLE_PLAY_PRO_PRODUCT_ID',
    'EXPO_PUBLIC_GOOGLE_PLAY_PRO_MONTHLY_BASE_PLAN_ID',
    'EXPO_PUBLIC_GOOGLE_PLAY_PRO_ANNUAL_BASE_PLAN_ID',
  ]) {
    assert.match(env, new RegExp(`^${name}=`, 'm'));
  }
});

test('native purchases are bound to the signed-in account and verified before finishing', async () => {
  const [service, hook] = await Promise.all([
    source('lib/nativeSubscriptions.ts'),
    source('hooks/useNativeSubscriptions.ts'),
  ]);
  // The call later gained an operation id argument; match the stable account-bound prefix.
  const verifyIndex = hook.indexOf('verifyNativePurchase(purchase, scope.owner!');
  const finishIndex = hook.indexOf('finishTransaction', verifyIndex);
  assert.match(hook, /appAccountToken: preparation\.appAccountToken/);
  assert.match(hook, /obfuscatedAccountId: preparation\.obfuscatedAccountId/);
  assert.match(service, /Authorization: `Bearer \$\{data\.session\.access_token\}`/);
  assert.ok(verifyIndex >= 0);
  assert.ok(finishIndex > verifyIndex, 'Store transactions must finish only after server verification');
  assert.doesNotMatch(service, /refresh_token|service.role|password/i);
});

test('purchase, restore and manage flows use additive native subscription endpoints', async () => {
  const [service, hook] = await Promise.all([
    source('lib/nativeSubscriptions.ts'),
    source('hooks/useNativeSubscriptions.ts'),
  ]);
  for (const endpoint of [
    '/api/native-subscriptions/status',
    '/api/native-subscriptions/prepare',
    '/api/native-subscriptions/verify/',
    '/api/native-subscriptions/manage',
  ]) assert.ok(service.includes(endpoint));
  assert.match(hook, /getAvailablePurchases/);
  assert.match(hook, /finishTransaction/);
  assert.match(hook, /Purchase cancelled\./);
  assert.match(hook, /Your membership is now active\./);
});

test('the approved mobile Pro entry points route to one native subscription screen', async () => {
  const [navigator, account, dashboard, screen, proNavigation] = await Promise.all([
    source('navigation/AppNavigator.tsx'),
    source('components/AccountSheet.tsx'),
    source('screens/DashboardScreen.tsx'),
    source('screens/subscreens/ProSubscriptionScreen.tsx'),
    source('lib/proNavigation.ts'),
  ]);
  assert.match(navigator, /name="ProSubscription"/);
  assert.match(account, /navigation\.navigate\('ProSubscription', \{\s*source: 'account_membership'/);
  assert.match(dashboard, /navigateToProSubscription\(navigation, source, context/);
  assert.match(proNavigation, /StackActions\.push\('ProSubscription', \{ source, context, feature \}\)/);
  // Prices come from the store only. No hardcoded amount may ship in the paywall.
  assert.doesNotMatch(screen, /£\d/);
  assert.match(screen, /displayPrice \?\? null/);
  assert.match(screen, /START MY 7-DAY FREE TRIAL/);
  assert.match(screen, /accessibilityLabel=\{trialAvailable \? 'Start my 7-day free trial' : 'Subscribe'\}/);
  assert.match(screen, /trialDisclosure\(selectedProduct\)/);
  assert.match(screen, /Restore purchases/);
  assert.match(screen, /Manage subscription/);
  assert.doesNotMatch(screen, /\/pricing|Stripe|PaymentSheet/);
});

test('native paywall leads with annual value and restrained personalisation copy', async () => {
  const [screen, prompt] = await Promise.all([
    source('screens/subscreens/ProSubscriptionScreen.tsx'),
    source('components/dashboard/UpgradeProCard.tsx'),
  ]);

  assert.match(screen, /Choose your plan/);
  assert.match(screen, /Monthly and annual membership include the same features/);
  assert.match(screen, /suffix: 'per year'/);
  assert.match(screen, /!price && loading \? <SkeletonBlock/);
  assert.match(screen, /price \? `\$\{price\}[^\n]+: 'Price unavailable'/);
  assert.doesNotMatch(screen, /Loading price/);
  assert.match(screen, /7-day free trial for eligible new subscribers\. Cancel anytime\./);
  const annual = screen.indexOf('title="Annual"'), monthly = screen.indexOf('title="Monthly"');
  assert.ok(annual >= 0 && monthly >= 0);
  assert.ok(annual < monthly);
  assert.match(screen, /const THIS_WEEK_FEATURES = \[/);
  const featureBlock = /const THIS_WEEK_FEATURES = \[([\s\S]*?)\] as const;/.exec(screen)?.[1] ?? '';
  assert.equal((featureBlock.match(/^  '/gm) ?? []).length, 3);
  const features = screen.indexOf('...THIS_WEEK_FEATURES,');
  assert.match(screen, /\.\.\.THIS_WEEK_FEATURES,\s*\]\)\]\.map\(\(feature\)/);
  assert.ok(features >= 0 && features < annual);
  assert.doesNotMatch(screen, /ScreenHero/);
  // Moment 1 lives under the score on Today and pulls its copy from one place.
  assert.match(prompt, /PRO_MOMENTS\.score/);
  assert.doesNotMatch(prompt, /Upgrade to Pro/);
});

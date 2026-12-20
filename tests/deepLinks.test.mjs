import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const deepLinksSource = readFileSync(new URL('lib/deepLinks.ts', root), 'utf8');
function loadDeepLinks(initialUrl = null) {
  let urlListener = null;
  const compiled = ts.transpileModule(deepLinksSource, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: 'deepLinks.ts',
  }).outputText;

  const module = { exports: {} };
  const context = vm.createContext({
    URLSearchParams,
    module,
    exports: module.exports,
    require(specifier) {
      if (specifier === '@react-navigation/native') {
        return { getStateFromPath: (path) => ({ path }) };
      }
      if (specifier === 'react-native') {
        return {
          Linking: {
            getInitialURL: async () => initialUrl,
            addEventListener: (_event, listener) => {
              urlListener = listener;
              return { remove() { urlListener = null; } };
            },
          },
        };
      }
      throw new Error(`Unexpected import: ${specifier}`);
    },
  });

  new vm.Script(`(function (exports, require, module) { ${compiled}\n})`)
    .runInContext(context)(module.exports, context.require, module);
  return {
    deepLinks: module.exports,
    emitUrl(url) {
      urlListener?.({ url });
    },
  };
}

/** The real notification destination resolver, with its two pure dependencies stubbed faithfully. */
function loadResolver() {
  const compiled = ts.transpileModule(readFileSync(new URL('lib/notificationDestinations.ts', root), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-5][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
  const mocks = {
    './weeklyReport': { isReportWeek: (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && new Date(`${value}T00:00:00Z`).getUTCDay() === 1 },
    './deepLinks': { isValidCommunityPostId: (value) => typeof value === 'string' && uuid.test(value) },
  };
  new vm.Script(`(function (exports, require, module) { ${compiled}\n})`)
    .runInContext(vm.createContext({ module, exports: module.exports }))(module.exports, (name) => {
      if (!(name in mocks)) throw new Error(`Unexpected import: ${name}`);
      return mocks[name];
    }, module);
  return module.exports;
}

test('the custom-scheme contract accepts only supported, validated routes', () => {
  const { deepLinks } = loadDeepLinks();
  const token = 'header.payload.signature';
  const postId = '9f34c5ab-14e9-4bb0-8c2a-1e787fdf265e';

  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath(`shared-calendar?token=${token}`), undefined);
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath('shared-calendar'), undefined);
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath(`community/${postId}`).path, `community/${postId}`);
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath('score').path, 'today?openScoreDetail=true');
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath('progress').path, 'today?openScoreDetail=true');
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath('community/not-a-uuid'), undefined);
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath('auth/callback?code=private'), undefined);
  assert.equal(deepLinks.deepLinkingOptions.getStateFromPath('unsupported/path'), undefined);
});

test('community identifiers reject malformed values', () => {
  const { deepLinks } = loadDeepLinks();

  assert.equal(deepLinks.isValidCommunityPostId('9f34c5ab-14e9-4bb0-8c2a-1e787fdf265e'), true);
  assert.equal(deepLinks.isValidCommunityPostId('9f34c5ab-14e9-4bb0-not-valid'), false);
});

test('retired calendar URLs are ignored on cold and warm launches', async () => {
  const token = 'header.payload.signature';

  for (const url of ['dadhealth://shared-calendar', `dadhealth://shared-calendar?token=${token}`]) {
    const { deepLinks, emitUrl } = loadDeepLinks(url);

    assert.equal(await deepLinks.deepLinkingOptions.getInitialURL(), null);

    const received = [];
    const unsubscribe = deepLinks.deepLinkingOptions.subscribe(
      (url) => received.push(url)
    );

    emitUrl('dadhealth://unsupported/path');
    emitUrl(`dadhealth://shared-calendar?token=${token}`);
    emitUrl('dadhealth://shared-calendar');
    emitUrl('dadhealth://today');

    assert.deepEqual(received, ['dadhealth://today']);

    unsubscribe();
    emitUrl('dadhealth://today');
    assert.equal(received.length, 1);
  }
});

test('supported cold launch URLs remain available', async () => {
  const postId = '9f34c5ab-14e9-4bb0-8c2a-1e787fdf265e';
  for (const path of ['today', 'score', 'progress', `community/${postId}`]) {
    const url = `dadhealth://${path}`;
    const { deepLinks } = loadDeepLinks(url);
    assert.equal(await deepLinks.deepLinkingOptions.getInitialURL(), url);
  }
});

test('push lifecycle preserves readiness without resuming retired invitations', () => {
  const app = readFileSync(new URL('App.js', root), 'utf8');
  const rootNavigator = readFileSync(new URL('contexts/RootNavigator.tsx', root), 'utf8');
  const manager = readFileSync(new URL('components/DeepLinkManager.tsx', root), 'utf8');

  assert.match(app, /linking=\{deepLinkingOptions\}/);
  assert.match(rootNavigator, /<DeepLinkManager navigationRef=\{navigationRef\} \/>/);
  assert.match(manager, /const appDestinationReady = !user \|\| onboardingComplete === true/);
  assert.match(manager, /navigationReady && appDestinationReady/);
  assert.match(manager, /Boolean\(user && onboardingComplete === true\)/);
  assert.match(manager, /AppState\.addEventListener\('change'/);
  assert.match(manager, /navigationRef\.addListener\('state'/);
  assert.match(manager, /setPushNavigationLifecycleReady\(false, false\)/);
  assert.doesNotMatch(manager, /readPendingCoParentInvite|SharedCalendar|previousOffline/);
});

test('notification destinations remain pending through auth remounts and validate community IDs', () => {
  const push = readFileSync(new URL('lib/pushNotifications.ts', root), 'utf8');
  const destinations = readFileSync(new URL('lib/notificationDestinations.ts', root), 'utf8');

  assert.match(push, /pendingShownWhileSignedOut/);
  assert.match(push, /setPushNavigationLifecycleReady/);
  assert.match(push, /authenticatedDestinationReady/);
  // Push taps resolve through the shared resolver and navigate to its route.
  assert.match(push, /const target=resolveNotificationDestination\(data as Record<string,unknown>\);/);
  assert.match(push, /if\(target\.params\) navigate\(target\.route,target\.params\); else navigate\(target\.route\);/);
  assert.match(destinations, /isValidCommunityPostId\(data\.post_id\)/);

  const { resolveNotificationDestination: resolve } = loadResolver();
  const postId = '9f34c5ab-14e9-4bb0-8c2a-1e787fdf265e';
  assert.equal(resolve({ type: 'community_reply', post_id: postId }).route, 'CommunityPostThread');
  assert.equal(resolve({ type: 'community_like', post_id: postId }).params.postId, postId);
  assert.equal(resolve({ type: 'community_reply', post_id: 'not-a-uuid' }), null, 'community IDs are validated');
  assert.equal(resolve({ type: 'co_parent_event_added' }), null);
  for (const [link, screen] of [['/', 'Home'], ['/bond', 'Bond'], ['/fitness', 'Fit'], ['/mind', 'Mind'], ['/community', 'Squad']]) {
    const target = resolve({ link });
    assert.equal(target.route, 'Tabs', link);
    assert.equal(target.params.screen, screen, link);
  }
  assert.equal(resolve({ link: '/unknown' }), null);
});

test('Custom links do not add Universal Links or Android App Links', () => {
  const appConfig = readFileSync(new URL('app.json', root), 'utf8');
  assert.match(appConfig, /"scheme": "dadhealth"/);
  assert.doesNotMatch(appConfig, /associatedDomains|intentFilters|assetlinks|apple-app-site-association/);
});

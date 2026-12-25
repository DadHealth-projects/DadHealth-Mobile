import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const biometricSource = readFileSync(new URL('../lib/biometric.ts', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = biometricSource.indexOf(start);
  const endIndex = biometricSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `Missing ${start}`);
  assert.notEqual(endIndex, -1, `Missing ${end}`);
  return biometricSource.slice(startIndex, endIndex);
}

test('enrollment requires strong authentication before generating or storing credentials', () => {
  const enrollment = sourceBetween(
    'export async function enrollBiometricCredential',
    'export async function clearBiometricCredentials',
  );

  assert.match(enrollment, /LocalAuthentication\.authenticateAsync\([\s\S]*?disableDeviceFallback: true,[\s\S]*?biometricsSecurityLevel: 'strong'[\s\S]*?if \(!authenticationResult\.success\) return authenticationResult;[\s\S]*?Crypto\.getRandomBytesAsync/);
  assert.match(enrollment, /SecureStore\.setItemAsync\(CREDENTIAL_KEY, credential, secureStoreOptions\)/);
});

test('Face ID is invoked by biometric login before the credential exchange', () => {
  const login = sourceBetween(
    'async function performBiometricLogin',
    'export async function biometricLogin',
  );

  const authenticationIndex = login.indexOf('LocalAuthentication.authenticateAsync');
  const credentialReadIndex = login.indexOf('SecureStore.getItemAsync(CREDENTIAL_KEY');
  const exchangeIndex = login.indexOf('/api/auth/biometric/exchange');

  assert.ok([authenticationIndex, credentialReadIndex, exchangeIndex].every(index => index >= 0));
  assert.ok(authenticationIndex < credentialReadIndex);
  assert.ok(credentialReadIndex < exchangeIndex);
});

test('the new credential does not reuse the biometric-gated v3 Keychain item', () => {
  assert.match(biometricSource, /dadhealth\.biometric\.device\.v4\.credential/);
  assert.doesNotMatch(biometricSource, /dadhealth\.biometric\.device\.v3\.credential/);
  assert.doesNotMatch(biometricSource, /requireAuthentication:\s*true/);
});

test('biometric challenges are confined to enrollment and login', () => {
  const authenticationCalls = biometricSource.match(/LocalAuthentication\.authenticateAsync/g) ?? [];
  assert.equal(authenticationCalls.length, 2);

  const login = sourceBetween(
    'async function performBiometricLogin',
    'export async function biometricLogin',
  );
  assert.match(login, /LocalAuthentication\.authenticateAsync/);
});

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Root retains the old biometric presenter until dismissal and defers late enrollment behind Dashboard', () => {
  const root = read('contexts/RootNavigator.tsx');
  const begin = root.indexOf('const biometricVisible =');
  const end = root.indexOf('return (', begin);
  assert.ok(begin >= 0 && end > begin);
  const visibility = Function('owner', 'pendingBiometricEnrollment', 'biometricOwner', 'dashboardBusy',
    'waitingForSession', 'showDeletionNotice', 'onboardingComplete', 'allowed',
    root.slice(begin,end) + 'return [modalOwner,biometricVisible];');
  const render = (id, pending, presented, busy = false) =>
    visibility(id, pending, presented, busy, false, false, true, true);
  assert.deepEqual(visibility('a',true,null,false,false,false,true,false), [null,false]);
  assert.match(root, /<BiometricEnrollmentModal key=\{`biometric:\$\{modalOwner\}`\}/);
  assert.deepEqual(render('a',true,null,true), [null,false]);
  assert.deepEqual(render('a',true,null), ['a',true]);
  assert.deepEqual(render('a',false,'a'), ['a',false]);
  assert.deepEqual(render('b',true,'a'), ['a',false]);
  assert.deepEqual(render('b',true,null), ['b',true]);
  assert.deepEqual(render('b',false,null), [null,false]);
  assert.match(root, /presented: Boolean\(modalOwner\)/);
  assert.match(root, /onDismiss=\{\(\) => setBiometricOwner\(current => current === modalOwner \? null : current\)/);
  assert.match(read('contexts/AuthContext.tsx'), /setPendingEnrollment\(current => current === creds \? null : current\)/);
});

function enrollment(os, complete) {
  const exports = {}, alerts = [], calls = [], effects = [], refs = [];
  let slot = 0;
  const react = {
    createContext: value => value,
    createElement: (type, props, ...children) => ({type,props,children}),
    useState: initial => [initial, () => {}],
    useRef: initial => refs[slot++] ??= { current: initial },
    useEffect: fn => effects.push(fn),
  };
  const mocks = {
    react: { ...react, default: react },
    'react-native': { Modal:'Modal', View:'View', Text:'Text', Pressable:'Pressable',
      Alert:{ alert: (...args) => alerts.push(args) }, Platform:{ OS:os } },
    '@expo/vector-icons': { Feather:'Icon' }, '../theme': { colors:{} }, './ui/ButtonLoadingLine': {},
    '../contexts/AuthContext': { useAuth: () => ({ completeBiometricEnrollment:complete }) },
    '../lib/biometric': { getBiometricLabel: async () => 'Biometrics' },
  };
  const js = ts.transpileModule(read('components/BiometricEnrollmentModal.tsx'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop:false,
  }}).outputText;
  Function('exports','require',js)(exports, key => { assert.ok(key in mocks,key); return mocks[key]; });
  return { alerts, calls, render(visible) {
    slot = 0;
    const modal = exports.default({ visible, onShow: () => calls.push('show'), onDismiss: () => calls.push('dismiss') });
    effects.splice(0).forEach(fn => fn());
    return modal;
  } };
}

test('iOS skip completes once and waits for native dismissal, Android releases on the hidden commit', async () => {
  for (const os of ['ios','android']) {
    const actions = [];
    const h = enrollment(os, async enable => { actions.push(enable); return {error:null}; });
    const modal = h.render(true);
    modal.props.onShow();
    await Promise.all([modal.props.onRequestClose(), modal.props.onRequestClose()]);
    assert.deepEqual(actions,[false]);
    assert.deepEqual(h.calls,['show']);
    const hidden = h.render(false);
    assert.equal(hidden.props.visible,false);
    if (os === 'ios') {
      assert.deepEqual(h.calls,['show']);
      hidden.props.onDismiss();
    } else assert.equal(hidden.props.animationType,'none');
    assert.deepEqual(h.calls,['show','dismiss']);
  }
});

test('biometric errors remain retryable and late errors after an account change stay hidden', async () => {
  let finish;
  const h = enrollment('ios', enable => {
    assert.equal(enable,true);
    return new Promise(resolve => { finish = resolve; });
  });
  const modal = h.render(true);
  const enable = modal.children[0].children[0].children.find(child => child?.type === 'Pressable').props.onPress;
  const first = enable();
  finish({error:'Try again'}); await first;
  assert.equal(h.alerts[0][1],'Try again');
  assert.deepEqual(h.calls,[]);
  const retry = enable();
  h.render(false);
  finish({error:'Stale failure'}); await retry;
  assert.equal(h.alerts.length,1);
});

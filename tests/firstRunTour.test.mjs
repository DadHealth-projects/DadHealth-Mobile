import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
function loadHandoff() {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read('lib/onboardingHandoff.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
  return exports;
}

test('the tour is pending only right after this account finishes onboarding, and only once', () => {
  const h = loadHandoff();
  h.setupOwner('dad-a', false);
  assert.equal(h.firstRunTourPending('dad-a'), false, 'not before onboarding completes');
  h.beginInitialCheckIn('dad-a');
  assert.equal(h.firstRunTourPending('dad-a'), true);
  assert.equal(h.firstRunTourPending('dad-b'), false, 'never for another account');
  h.finishFirstRunTour('dad-a');
  assert.equal(h.firstRunTourPending('dad-a'), false, 'shown once');
  assert.equal(h.initialCheckInPending('dad-a'), true, 'the first check-in handoff continues after the tour');
  assert.equal(h.setupBlocksUpgrade('dad-a'), true, 'no paywall until the first check-in is handled');
});

test('account switch clears a pending tour; existing members never see it', () => {
  const h = loadHandoff();
  h.setupOwner('dad-a', false);
  h.beginInitialCheckIn('dad-a');
  h.setupOwner('dad-b', true);
  assert.equal(h.firstRunTourPending('dad-a'), false);
  assert.equal(h.firstRunTourPending('dad-b'), false, 'an already-onboarded member gets no tour');
});

test('three skippable screens, the last starts the check-in, and nothing mentions Pro or price', () => {
  const tour = read('components/onboarding/FirstRunTour.tsx');
  const titles = [...tour.matchAll(/title: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(titles, ['Your Dad Health Score', 'Body, Mind and Bond', 'Your first check-in']);
  assert.match(tour, /accessibilityLabel="Skip the introduction"/);
  assert.match(tour, /onRequestClose=\{\(\) => onFinish\(false\)\}/, 'Android back skips');
  assert.match(tour, /label=\{last \? 'Start my check-in' : 'Next'\}/);
  assert.match(tour, /last \? onFinish\(true\) : setIndex\(index \+ 1\)/);
  assert.match(tour, /accessibilityLabel=\{`Step \$\{index \+ 1\} of \$\{FIRST_RUN_TOUR_STEPS\.length\}`\}/);
  assert.doesNotMatch(tour, /\bPro\b|£|price|subscribe|trial/i, 'no paywall during onboarding');
});

test('Today shows the tour before any other prompt and ends on the first check-in', () => {
  const screen = read('screens/DashboardScreen.tsx');
  assert.match(screen, /const \[tourVisible, setTourVisible\] = useState\(\(\) => firstRunTourPending\(user\.id\)\);/);
  assert.match(screen, /const tourBusy = tourVisible \|\| tourNativePresented;/);
  assert.match(screen, /!tourBusy && !checkInModalOpen && !requestedCheckIn && !scoreSheetOpen/, 'automatic check-in waits for the tour');
  assert.match(screen, /eligible=\{permissionPresented \|\| \(permissionEligible && !manualModalBlocked/);
  assert.match(screen, /const manualModalBlocked = pushModalBusy/);
  assert.match(screen, /visible=\{tourVisible && !biometricPresented\}/);
  const gate = screen.indexOf('const dashboardModalBusy =');
  const gateEnd = screen.indexOf(';', screen.indexOf('const pushModalBusy =', gate));
  const begin = screen.indexOf('if (!startCheckInAfterTour.current');
  const end = screen.indexOf('}, [pushModalBusy', begin);
  assert.ok(gate >= 0 && gateEnd > gate && begin > gateEnd && end > begin);
  const run = state => vm.runInNewContext('(function(){' + screen.slice(gate, gateEnd + 1) + screen.slice(begin, end) + '})()', state);
  let opened = 0;
  const state = { startCheckInAfterTour: { current: true }, isFocused: true, loading: false,
    checkedInToday: false, openDailyCheckIn: () => opened++ };
  const blockers = ['tourBusy','checkInModalOpen','checkInNativePresented','reportOpen','reportNativePresented',
    'scoreSheetOpen','scoreNativePresented','permissionPresented','pendingBiometricEnrollment','crisisOpen',
    'openWeeklyReport','openScoreDetail','requestedCheckIn'];
  for (const key of blockers) state[key] = false;
  for (const key of blockers) {
    state[key] = true;
    run(state);
    assert.equal(opened, 0, key);
    assert.equal(state.startCheckInAfterTour.current, true, key);
    state[key] = false;
  }
  run(state); run(state);
  assert.equal(opened, 1);
  assert.equal(state.startCheckInAfterTour.current, false);
  assert.match(screen, /onDismiss=\{\(\) => setTourNativePresented\(false\)\}/);
  assert.match(screen, /finishFirstRunTour\(user\.id\);\s*startCheckInAfterTour\.current = startCheckIn;\s*setTourVisible\(false\);/);
});

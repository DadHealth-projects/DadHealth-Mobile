import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Mind Plan keeps the verified sheet and a neutral membership action', async () => {
  const [mind, card, sheet] = await Promise.all([
    readFile(new URL('screens/MindScreen.tsx', root), 'utf8'),
    readFile(new URL('components/mind/MindPlanLockedCard.tsx', root), 'utf8'),
    readFile(new URL('components/mind/PersonalisedMindPlanSheet.tsx', root), 'utf8'),
  ]);

  assert.match(mind, /planAccess === true \? \([\s\S]*?setMindPlanOpen\(true\)/);
  assert.match(mind, /planAccess === false \? \([\s\S]*?<MindPlanLockedCard/);
  assert.match(mind, /navigateToProSubscription\(navigation, 'mind_plan'/);
  assert.match(mind, /<PersonalisedMindPlanSheet[\s\S]*?onClose=/);
  assert.match(card, /label="View membership" onPress=\{onUnlock\}/);
  assert.match(card, /trackEvent\('lock_viewed'/);
  assert.doesNotMatch(card, /ProFeatureLockedCard|Unlock my plan|blurred-preview|crown/);
  assert.match(card, /<LimeButton/);
  assert.doesNotMatch(card, /PREVIEW_ROW_WIDTHS|shadowRadius/);
  assert.doesNotMatch(card, /recommendation|generated plan|try this next/i);
  assert.match(sheet, /Start my plan/);
  assert.match(sheet, /Mark as done/);
  assert.doesNotMatch(sheet, /mood, Dad Health Score and history|Your plan content will appear/);
});

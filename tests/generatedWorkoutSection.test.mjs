import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(
  new URL('../components/fitness/GeneratedWorkoutSection.tsx', import.meta.url),
  'utf8'
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React,
    esModuleInterop: true,
  },
}).outputText;

const react = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children };
  },
};

const mocks = {
  react,
  'react-native': { Text: 'Text', View: 'View' },
  '../LimeButton': 'LimeButton',
  '../dashboard/TagPill': 'TagPill',
};

const module = { exports: {} };

vm.runInNewContext(compiled, {
  module,
  exports: module.exports,
  require(name) {
    assert.ok(Object.hasOwn(mocks, name), `Unexpected import: ${name}`);
    return mocks[name];
  },
});

const GeneratedWorkoutSection = module.exports.default;

function collect(node, type, result = []) {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, type, result);
  } else if (node && typeof node === 'object') {
    if (node.type === type) result.push(node);
    collect(node.children, type, result);
  }
  return result;
}

function textContent(node) {
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  return node && typeof node === 'object'
    ? textContent(node.children)
    : '';
}

for (const count of [1, 2, 4, 5]) {
  test(`generated workout renders correct labels for ${count} exercises`, () => {
    let opened = 0;

    const workout = {
      id: 'synthetic-workout',
      title: 'Test workout',
      duration_minutes: 20,
      equipment: 'none',
      focus: 'full_body',
      exercises: Array.from({ length: count }, (_, i) => ({
        id: `exercise-${i + 1}`,
        name: `Exercise ${i + 1}`,
      })),
    };

    const tree = GeneratedWorkoutSection({
      workout,
      onOpen: () => { opened++; },
    });

    const labels = collect(tree, 'TagPill').map(n => n.props.label);
    const texts = collect(tree, 'Text').map(textContent);

    assert.ok(labels.includes(`${count} ${count === 1 ? 'move' : 'moves'}`));

    const more = texts.filter(value => /^\+\d+ more move/.test(value));

    if (count <= 3) {
      assert.deepEqual(more, []);
    } else {
      const remaining = count - 3;
      assert.deepEqual(more, [
        `+${remaining} more ${remaining === 1 ? 'move' : 'moves'} in the full workout`,
      ]);
    }

    for (let i = 1; i <= count; i++) {
      assert.equal(
        texts.includes(`Exercise ${i}`),
        i <= 3,
        `Exercise ${i} preview visibility`
      );
    }

    const button = collect(tree, 'LimeButton')
      .find(n => n.props.label === 'View workout');

    assert.ok(button, 'View workout button must remain available');
    button.props.onPress();
    assert.equal(opened, 1);
  });
}

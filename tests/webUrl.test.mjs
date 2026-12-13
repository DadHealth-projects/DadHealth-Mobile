import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(
  new URL('../lib/webUrl.ts', import.meta.url), 'utf8'
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function load(value) {
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    process: {
      env: value === undefined ? {} : {
        EXPO_PUBLIC_WEB_URL: value,
      },
    },
  });
  return exports.webUrl;
}

test('BUG-24: missing address fails immediately', () => {
  assert.throws(() => load(undefined), /missing EXPO_PUBLIC_WEB_URL/);
});

test('BUG-24: empty address fails immediately', () => {
  assert.throws(() => load(''), /missing EXPO_PUBLIC_WEB_URL/);
});

test('BUG-24: whitespace address fails immediately', () => {
  assert.throws(() => load('   '), /missing EXPO_PUBLIC_WEB_URL/);
});

test('BUG-24: localhost address is preserved', () => {
  assert.equal(load('http://localhost:8080'), 'http://localhost:8080');
});

test('BUG-24: trailing slashes are removed', () => {
  assert.equal(load('http://localhost:8080///'), 'http://localhost:8080');
});

test('BUG-24: production address remains unchanged', () => {
  assert.equal(load('https://www.dadhealth.co.uk'), 'https://www.dadhealth.co.uk');
});

test('BUG-24: apex hostname normalization is preserved', () => {
  assert.equal(load('https://dadhealth.co.uk/'), 'https://www.dadhealth.co.uk');
});

test('BUG-24: configuration is imported during startup', () => {
  const startup = readFileSync(
    new URL('../index.js', import.meta.url), 'utf8'
  );
  assert.match(startup, /^import ['"]\.\/lib\/webUrl['"];/);
});

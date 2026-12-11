import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const source = await readFile(
  new URL('../lib/milestonePhotoUrls.ts', import.meta.url),
  'utf8'
);

const {
  resolveMilestonePhotoUrls,
  MILESTONE_PHOTO_URL_TTL,
} = await import(
  'data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(source)).toString('base64')
);

const owner = '05000000-0000-4000-8000-000000000001';
const otherOwner = '05000000-0000-4000-8000-000000000002';
const first = '06000000-0000-4000-8000-000000000001';
const second = '06000000-0000-4000-8000-000000000002';

const pathFor = (id) => owner + '/' + id + '.jpg';

test('No photo references require no signing request', async () => {
  const result = await resolveMilestonePhotoUrls(
    owner,
    [{ id: first, photo_url: null }],
    async () => assert.fail('Unexpected signing request')
  );

  assert.deepEqual(result, {});
});

test('Signs owned canonical paths in one batch', async () => {
  let calls = 0;

  const result = await resolveMilestonePhotoUrls(
    owner,
    [
      { id: first, photo_url: 'legacy-public-url' },
      { id: second, photo_url: pathFor(second) },
    ],
    async (paths, expiresIn) => {
      calls++;

      assert.deepEqual(paths, [
        pathFor(first),
        pathFor(second),
      ]);

      assert.equal(expiresIn, 900);

      return {
        error: null,
        data: paths.map((path, index) => ({
          path,
          signedUrl: 'https://example.invalid/signed/' + index,
          error: null,
        })),
      };
    }
  );

  assert.equal(calls, 1);
  assert.equal(MILESTONE_PHOTO_URL_TTL, 900);

  assert.deepEqual(result, {
    [first]: 'https://example.invalid/signed/0',
    [second]: 'https://example.invalid/signed/1',
  });
});

test('Stored references cannot redirect signing to another owner', async () => {
  await resolveMilestonePhotoUrls(
    owner,
    [{
      id: first,
      photo_url: otherOwner + '/' + first + '.jpg',
    }],
    async (paths) => {
      assert.deepEqual(paths, [pathFor(first)]);

      return { data: [], error: null };
    }
  );
});

test('Invalid milestone identifiers are never signed', async () => {
  const result = await resolveMilestonePhotoUrls(
    owner,
    [{ id: '../other-owner', photo_url: 'present' }],
    async () => assert.fail('Unexpected signing request')
  );

  assert.deepEqual(result, {});
});

test('Invalid owner identifiers are rejected', async () => {
  await assert.rejects(
    resolveMilestonePhotoUrls(
      '../other-owner',
      [],
      async () => assert.fail('Unexpected signing request')
    ),
    /Invalid milestone photo owner/
  );
});

test('Unexpected paths and failed signatures are excluded', async () => {
  const result = await resolveMilestonePhotoUrls(
    owner,
    [
      { id: first, photo_url: 'present' },
      { id: second, photo_url: 'present' },
    ],
    async () => ({
      error: null,
      data: [
        {
          path: otherOwner + '/' + first + '.jpg',
          signedUrl: 'https://example.invalid/unexpected',
          error: null,
        },
        {
          path: pathFor(first),
          signedUrl: null,
          error: 'Not found',
        },
        {
          path: pathFor(second),
          signedUrl: 'https://example.invalid/valid',
          error: null,
        },
      ],
    })
  );

  assert.deepEqual(result, {
    [second]: 'https://example.invalid/valid',
  });
});

test('Signing service failure is not treated as missing photos', async () => {
  await assert.rejects(
    resolveMilestonePhotoUrls(
      owner,
      [{ id: first, photo_url: 'present' }],
      async () => ({
        data: null,
        error: new Error('Network failure'),
      })
    ),
    /Unable to authorize milestone photos/
  );
});

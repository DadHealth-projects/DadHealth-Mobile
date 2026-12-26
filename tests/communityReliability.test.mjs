import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('Global and Circle feeds automatically request stable 50-post pages and expose retryable page errors', async () => {
  const [hook, screen] = await Promise.all([
    read('hooks/useCommunityFeed.ts'),
    read('screens/subscreens/CommunityFeedScreen.tsx'),
  ]);
  assert.match(hook, /const PAGE_SIZE = 50/);
  assert.match(hook, /loadMoreInFlight\.current/);
  assert.match(hook, /!existing\.has\(post\.id\)/);
  assert.match(hook, /setPaginationError\(`We could not load older/);
  assert.match(screen, /onScroll=\{onFeedScroll\}/);
  assert.match(screen, /contentOffset\.y \+ layoutMeasurement\.height >= contentSize\.height - 480/);
  assert.match(screen, /feed\.paginationError[\s\S]*?Retry/);
});

test('A lost post or comment response is checked by stable ID before a manual idempotent retry', async () => {
  const [create, thread] = await Promise.all([
    read('screens/subscreens/CreateCommunityPostScreen.tsx'),
    read('screens/subscreens/CommunityPostThreadScreen.tsx'),
  ]);
  // c945d40: posts are inserted with the stable id and retried only after a status check; replies keep the
  // idempotent upsert. Either way an uncertain write is never blindly repeated.
  assert.match(create, /\.from\('posts'\)\s*\.insert\(pending\.payload\)/);
  assert.match(create, /if \(submissionUncertain && !safeToRetry\) return;/);
  assert.match(thread, /\.upsert\(pending\.payload, \{ onConflict: 'id', ignoreDuplicates: true \}\)/);
  for (const source of [create, thread]) {
    assert.match(source, /Crypto\.randomUUID\(\)/);
    assert.match(source, /\.select\('id'\)\.eq\('id', pending\.id\)/);
    assert.match(source, /Check (?:post|reply) status/);
    assert.match(source, /submissionUncertain|commentUncertain/);
  }
  assert.match(create, /No post was found\. You can safely try again\./);
  assert.match(thread, /No reply was found\. You can safely try again\./);
});

test('Hourly named-post conflict has safe copy; anonymous posts keep user_id null', async () => {
  const create = await read('screens/subscreens/CreateCommunityPostScreen.tsx');
  assert.match(create, /user_id: anonymous \? null : user\.id/);
  assert.doesNotMatch(create, /setError\([^)]*(?:insertError|caughtError|error)\./);
});

test('Community load failures have retries and trending failures are not shown as empty results', async () => {
  const [home, feed] = await Promise.all([
    read('screens/CommunityScreen.tsx'),
    read('screens/subscreens/CommunityFeedScreen.tsx'),
  ]);
  assert.match(home, /trendingError \? <RetryRow/);
  assert.match(home, /trendingCircleError \? <RetryRow/);
  assert.ok(home.includes('trendingCircleError || (isOffline && trendingCirclePosts.length === 0) ? null : trendingCirclePosts.length === 0'));
  assert.ok(home.includes('trendingTags.length === 0 && (trendingError || isOffline) ? null : trendingTags.length === 0'));
  assert.match(home, /We could not load trending topics/);
  assert.ok(feed.includes('<ScreenErrorNotice message={circleJoined !== true ? circleError : null} />'));
  assert.match(feed, /Try again/);
});

test('Community mutation handlers catch failures and always release busy state', async () => {
  const [actions, hook, thread] = await Promise.all([
    read('lib/communityPostActions.ts'),
    read('hooks/useCommunityFeed.ts'),
    read('screens/subscreens/CommunityPostThreadScreen.tsx'),
  ]);
  assert.match(actions, /catch \{[\s\S]*?We could not update this like/);
  assert.match(hook, /finally \{ otherActionLocks\.current\.delete\(postId\); setBusyId\(null\); \}/);
  assert.match(thread, /finally \{ postActionLock\.current = false; setPostActionBusy\(false\); \}/);
  assert.match(thread, /finally \{ respectLocks\.current\.delete\(comment\.id\); setRespectBusyId\(null\); \}/);
});
test('composer handles returned and thrown hourly limits without losing drafts or mislabelling failures', async () => {
  const source = await read('screens/subscreens/CreateCommunityPostScreen.tsx');
  const code = source.slice(source.indexOf('  const submit ='), source.indexOf('  const checkPostStatus')) +
    source.slice(source.indexOf('function initialsFromDisplayName'));
  const run = new Function('env', 'with(env){' + ts.transpile(code, {target: ts.ScriptTarget.ES2022}) + 'return submit()}');
  const ambiguous = ['FETCH_ERROR','ECONNRESET','EPIPE','08007','40003','OTHER'];
  for (const thrown of [false, true]) {
    for (const [error, limited] of [
      [{code:'P0001', message:'community_hourly_post_limit'}, true],
      [{code:'23505', constraint:'limit_posts_per_hour'}, true],
      [{code:'23505', message:'duplicate key violates unique constraint "limit_posts_per_hour"'}, true],
      [{code:'P0001', message:'other_community_hourly_post_limit'}, false],
      [{code:'23505', constraint:'limit_posts_per_hour_other'}, false],
      [{code:'FETCH_ERROR', message:'failed to fetch'}, false],
      ...ambiguous.slice(1).map(code => [{code},false]),
    ]) {
      let feedback, uncertain, payload;
      const env = {
        body:'draft', user:{id:'owner'}, isOffline:false, saving:false, savingRef:{current:false},
        route:{}, submissionUncertain:false, anonymous:true, tag:'MIND', pendingPost:{current:null},
        Crypto:{randomUUID:()=> 'id'}, setSaving(){}, setSafeToRetry(){},
        setError:value=>feedback=value, setSubmissionUncertain:value=>uncertain=value,
        supabase:{from:()=>({insert:async row=>{ payload=row; if(thrown) throw error; return {error}; }})},
      };
      await run(env);
      assert.equal(payload.user_id, null);
      assert.equal(env.body, 'draft');
      assert.equal(env.savingRef.current, false);
      if (limited) {
        assert.equal(feedback, "You've reached the hourly posting limit. Try again later.");
        assert.equal(uncertain, false);
        assert.equal(env.pendingPost.current, null);
      } else if (ambiguous.includes(error.code)) {
        assert.equal(uncertain, true, error.code);
        assert.equal(env.pendingPost.current.id, 'id');
        assert.match(feedback, /could not confirm/);
        env.submissionUncertain = uncertain;
        env.safeToRetry = false;
        payload = null;
        await run(env);
        assert.equal(payload, null);
      } else assert.match(feedback, /could not publish/);
    }
  }
});

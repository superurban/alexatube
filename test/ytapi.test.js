import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.YOUTUBE_API_KEY = 'test-key';
process.env.YOUTUBE_API_URL = 'https://api.test/youtube/v3';
const { apiPlaylist, apiSearchPlaylists, apiSearchVideos, isoSeconds } = await import('../src/ytapi.js');

/** Replaces fetch with canned answers per resource; records the requests. */
function mockFetch(answers) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const resource = u.pathname.split('/').pop();
    calls.push({ resource, params: Object.fromEntries(u.searchParams) });
    const body = typeof answers[resource] === 'function' ? answers[resource](u.searchParams) : answers[resource];
    return new Response(JSON.stringify(body ?? {}), { status: body?.error ? 403 : 200 });
  };
  return calls;
}

test('isoSeconds', () => {
  assert.equal(isoSeconds('PT3M20S'), 200);
  assert.equal(isoSeconds('PT1H2M3S'), 3723);
  assert.equal(isoSeconds('P1DT1S'), 86401);
  assert.equal(isoSeconds('bogus'), null);
});

test('video search adds durations, unescapes titles, keeps order', async () => {
  const calls = mockFetch({
    search: { items: [{ id: { videoId: 'aaaaaaaaaaa' } }, { id: { videoId: 'bbbbbbbbbbb' } }] },
    videos: {
      items: [
        { id: 'bbbbbbbbbbb', snippet: { title: 'Live', liveBroadcastContent: 'live' }, contentDetails: { duration: 'PT0S' } },
        { id: 'aaaaaaaaaaa', snippet: { title: 'Tom &amp; Jerry&#39;s Song' }, contentDetails: { duration: 'PT3M' } },
      ],
    },
  });
  const r = await apiSearchVideos('tom', { max: 10, locale: 'de-DE' });
  assert.deepEqual(r, [
    { id: 'aaaaaaaaaaa', title: "Tom & Jerry's Song", duration: 180, live_status: null },
    { id: 'bbbbbbbbbbb', title: 'Live', duration: 0, live_status: 'is_live' },
  ]);
  assert.equal(calls[0].params.type, 'video');
  assert.equal(calls[0].params.relevanceLanguage, 'de');
  assert.equal(calls[0].params.key, 'test-key');
});

test('playlist search includes item counts', async () => {
  mockFetch({
    search: { items: [{ id: { playlistId: 'PL1' }, snippet: { title: 'Lofi', channelTitle: 'Chill', thumbnails: { high: { url: 'https://i/x.jpg' } } } }] },
    playlists: { items: [{ id: 'PL1', contentDetails: { itemCount: 42 } }] },
  });
  assert.deepEqual(await apiSearchPlaylists('lofi'), [
    { id: 'PL1', url: 'https://www.youtube.com/playlist?list=PL1', title: 'Lofi', channel: 'Chill', count: 42, thumbnail: 'https://i/x.jpg' },
  ]);
});

test('playlist contents follow pages and skip private videos', async () => {
  mockFetch({
    playlists: { items: [{ snippet: { title: 'Meine Liste' } }] },
    playlistItems: (p) =>
      p.get('pageToken')
        ? { items: [{ snippet: { title: 'Zwei', resourceId: { videoId: 'bbbbbbbbbbb' } } }] }
        : {
            nextPageToken: 'n2',
            items: [
              { snippet: { title: 'Eins', resourceId: { videoId: 'aaaaaaaaaaa' } } },
              { snippet: { title: 'Private video', resourceId: { videoId: 'ccccccccccc' } } },
            ],
          },
  });
  assert.deepEqual(await apiPlaylist('PL1'), {
    title: 'Meine Liste',
    tracks: [
      { id: 'aaaaaaaaaaa', title: 'Eins' },
      { id: 'bbbbbbbbbbb', title: 'Zwei' },
    ],
  });
});

test('API errors surface as exceptions (caller falls back to yt-dlp)', async () => {
  mockFetch({ search: { error: { message: 'quotaExceeded' } } });
  await assert.rejects(apiSearchVideos('x'), /403 quotaExceeded/);
});

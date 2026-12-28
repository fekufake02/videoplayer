import { rankedSuggestions, type Media, type Suggestion } from './suggestions';
import test from 'node:test';
import assert from 'node:assert/strict';
import { driveDownloadUrl, drivePreviewUrl, seekTarget, officialFrame, recoveryBudget } from './playback';
import { extractEmbedMetadata } from './embedExtractor';

test('Drive playback goes directly to the provider and keeps access keys', () => {
  const url = driveDownloadUrl({ driveFileId: 'id123', driveViewUrl: 'https://drive.google.com/open?id=id123&resourcekey=abc' });
  assert.equal(drivePreviewUrl({ driveFileId: 'id123', driveViewUrl: 'https://drive.google.com/open?id=id123&resourcekey=abc' }), 'https://drive.google.com/file/d/id123/preview?resourcekey=abc');
  assert.equal(url, 'https://drive.usercontent.google.com/download?id=id123&export=download&resourcekey=abc');
  assert.equal(driveDownloadUrl({ driveFileId: 'id', driveStreamUrl: 'https://cdn.example.org/a.mp4' }), 'https://cdn.example.org/a.mp4');
});

test('keyboard seeks remain inside the video', () => {
  assert.equal(seekTarget('ArrowLeft', 2, 30), 0);
  assert.equal(seekTarget('ArrowRight', 29, 30), 30);
  assert.equal(seekTarget('Home', 21, 30), 0);
  assert.equal(seekTarget('End', 21, 30), 30);
  assert.equal(seekTarget('End', 21, Infinity), null);
  assert.equal(seekTarget('Tab', 2, 30), null);
});

test('fatal HLS retries stop until the stream stabilizes', () => {
  const retry = recoveryBudget();
  assert.deepEqual([0, 100, 200, 400, 31000].map(t => retry(t)), [true, true, false, false, true]);
});

test('official frame checks require HTTPS and a full hostname boundary', () => {
  assert.ok(officialFrame('https://www.youtube-nocookie.com/embed/abcdefghijk'));
  assert.equal(officialFrame('https://youtube.com.example.org'), false);
  assert.equal(officialFrame('http://drive.google.com'), false);
});

test('Drive account paths and download links preserve the file and resource key', async () => {
  const id = 'abcdefghijk_1234567';
  for (const link of [
    'https://drive.google.com/file/u/1/d/' + id + '/view?resourcekey=abc',
    'https://drive.usercontent.google.com/download?id=' + id + '&resourcekey=abc',
  ]) {
    const result = await extractEmbedMetadata(link);
    assert.equal(result.embedUrl, 'https://drive.google.com/file/d/' + id + '/preview?resourcekey=abc');
  }
});

test('YouTube privacy embeds and unlisted Vimeo links keep the correct target', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  const youtube = await extractEmbedMetadata('https://youtu.be/abcdefghijk');
  assert.equal(new URL(youtube.embedUrl!).hostname, 'www.youtube-nocookie.com');
  const vimeo = await extractEmbedMetadata('https://vimeo.com/123456789/abc123');
  assert.equal(new URL(vimeo.embedUrl!).searchParams.get('h'), 'abc123');
});

test('ranking excludes duplicates and the current item and prioritizes shared tags', () => {
  const current = { _id: '1', title: 'Mountains', tags: ['Travel'] } as Media;
  const items: Suggestion[] = [current,
    { _id: '2', title: 'Mountains', duration: 800, playCount: 1 },
    { _id: '3', title: 'Sea', tags: ['travel'], duration: 100, favorite: true },
    { _id: '3', title: 'Sea' },
  ].map(video => ({ source: 'vault', video: video as Media }));
  assert.deepEqual(rankedSuggestions(current, items, 'Related').map(i => i.video._id), ['3', '2']);
  for (const filter of ['Favorites', 'Under 10 min', 'Unplayed'] as const) {
    assert.deepEqual(rankedSuggestions(current, items, filter).map(i => i.video._id), ['3']);
  }
});

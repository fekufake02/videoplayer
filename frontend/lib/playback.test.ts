import { rankedSuggestions, type Media, type Suggestion } from './suggestions';
import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeDriveSources, driveSources, previewSources, driveDownloadUrl, drivePreviewUrl, seekTarget, officialFrame, recoveryBudget } from './playback';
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

test('Drive uses the supplied download URL and only forwards the file key to the alternate', () => {
  const supplied = 'https://drive.google.com/uc?id=file&export=download&token=private';
  const sources = driveSources({ driveFileId: 'file', driveStreamUrl: supplied,
    driveViewUrl: 'https://drive.google.com/file/d/file/view?resourcekey=abc' });
  assert.deepEqual(sources, [
    supplied + '&resourcekey=abc',
    'https://drive.usercontent.google.com/download?id=file&export=download&resourcekey=abc',
  ]);
  const cdn = 'https://media.example.org/movie.webm?sig=test';
  assert.deepEqual(driveSources({ driveFileId: 'file', driveStreamUrl: cdn }), [cdn]);
});

test('Direct Preview resolves saved file links and Drive shares without treating provider pages as files', () => {
  const file = 'https://media.example.org/movie.m3u8?sig=a%2Fb';
  assert.deepEqual(previewSources({ sourceUrl: file }), [file]);
  assert.deepEqual(previewSources({ directMediaUrl: 'https://cdn.example.org/play?sig=test' }),
    ['https://cdn.example.org/play?sig=test']);
  assert.deepEqual(previewSources({ directMediaUrl: 'https://www.youtube.com/watch?v=id' }), []);
  assert.deepEqual(previewSources({ sourceUrl: 'https://example.org/watch?file=movie.mp4' }), []);
  assert.deepEqual(previewSources({ directMediaUrl: 'javascript:example.mp4' }), []);
  const drive = previewSources({ sourceUrl: 'https://drive.google.com/file/d/file/view?resourcekey=abc' });
  assert.equal(drive.length, 2);
  for (const source of drive) {
    assert.equal(new URL(source).searchParams.get('resourcekey'), 'abc');
    assert.equal(new URL(source).searchParams.get('id'), 'file');
  }
});

test('native Drive playback requests bytes directly from Google with a separate browser key', () => {
  const item = { driveFileId: 'file_123', driveViewUrl: 'https://drive.google.com/file/d/file_123/view?resourcekey=abc' };
  const [media, ...fallbacks] = nativeDriveSources(item, 'browser-key');
  const url = new URL(media);
  assert.equal(url.origin, 'https://www.googleapis.com');
  assert.equal(url.pathname, '/drive/v3/files/file_123');
  assert.equal(url.searchParams.get('alt'), 'media');
  assert.equal(url.searchParams.get('key'), 'browser-key');
  assert.deepEqual(fallbacks, driveSources(item));
  assert.ok(fallbacks.every(link => link.includes('resourcekey=abc') && !link.includes('browser-key')));
  assert.deepEqual(nativeDriveSources(item, '  '), fallbacks);
  const cdn = 'https://cdn.example.org/file.mp4';
  assert.deepEqual(nativeDriveSources({ ...item, driveStreamUrl: cdn }, 'browser-key'), [cdn]);
});

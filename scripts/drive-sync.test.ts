import test from 'node:test';
import assert from 'node:assert/strict';
import { DriveService } from '../backend/src/services/driveService';
import { DriveVideo } from '../backend/src/models/DriveVideo';

test('folder sync sends the folder key only for listing and retains each file key across syncs', async t => {
  const old = process.env.GOOGLE_DRIVE_API_KEY;
  process.env.GOOGLE_DRIVE_API_KEY = 'server-test-key';
  t.after(() => {
    if (old === undefined) delete process.env.GOOGLE_DRIVE_API_KEY;
    else process.env.GOOGLE_DRIVE_API_KEY = old;
  });
  const service = new DriveService();
  const folder = 'https://drive.google.com/drive/folders/sharedFolder123456?resourcekey=folder-key';
  const row = { driveFileId: 'item1', save: async () => {} };
  t.mock.method(DriveVideo, 'findOne', async () => row);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, '/drive/v3/files');
    assert.equal(new Headers(init.headers).get('X-Goog-Drive-Resource-Keys'), 'sharedFolder123456/folder-key');
    requests++;
    return Response.json({ files: [{ id: 'item1', name: 'movie.mp4', mimeType: 'video/mp4',
      resourceKey: requests === 1 ? 'file-key' : undefined }] });
  });
  for (let i = 0; i < 2; i++) {
    const result = await service.syncFolder(folder);
    assert.equal(result.syncedCount, 1);
    const file = result.videos[0];
    for (const link of [file.driveStreamUrl, file.driveViewUrl]) {
      assert.equal(new URL(link!).searchParams.get('resourcekey'), 'file-key');
      assert.doesNotMatch(link!, /server-test-key|folder-key/);
    }
  }
  assert.equal(requests, 2);
});

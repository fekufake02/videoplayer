import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchVault } from './vaultActivity';
import type { ISettings } from '../types';

function setup(t: import('node:test').TestContext, options: Partial<ISettings>) {
  const media = { paused: false, muted: false, pause() { this.paused = true; } };
  const doc = Object.assign(new EventTarget(), { hidden: false, querySelectorAll: () => [media] });
  const win = new EventTarget();
  const state = { locks: 0, covers: 0, suspended: false };
  Object.assign(globalThis, { window: win, document: doc, HTMLIFrameElement: class {} });
  const dispose = watchVault({
    settings: { pauseOnTabSwitch: false, ...options } as ISettings,
    lock: () => state.locks++,
    cover: () => state.covers++,
    suspend: value => { state.suspended = value; },
  });
  t.after(() => {
    dispose();
    for (const name of ['window', 'document', 'HTMLIFrameElement']) Reflect.deleteProperty(globalThis, name);
  });
  return { media, win, state, dispose, hide(hidden: boolean) {
    doc.hidden = hidden;
    doc.dispatchEvent(new Event('visibilitychange'));
  } };
}

test('disabled switches leave playback alone and pagehide locks once', t => {
  const { state, win, hide, media } = setup(t, { autoLockDuration: 0 });
  hide(true);
  win.dispatchEvent(new Event('blur'));
  assert.deepEqual(state, { locks: 0, covers: 0, suspended: false });
  assert.equal(media.paused || media.muted, false);
  win.dispatchEvent(new Event('pagehide'));
  win.dispatchEvent(new Event('pagehide'));
  assert.equal(state.locks, 1);
});

test('background mute restores only changes made by the app', t => {
  const { media, hide, state } = setup(t, { muteOnTabSwitch: true });
  hide(true);
  assert.ok(media.muted && !media.paused && state.suspended);
  hide(false);
  assert.ok(!media.muted && !state.suspended);
  media.muted = true;
  hide(true);
  hide(false);
  assert.equal(media.muted, true);
});

test('pause and shield can apply without locking or unmuting', t => {
  const { media, hide, state } = setup(t, { pauseOnTabSwitch: true, shieldOnTabSwitch: true });
  hide(true);
  hide(false);
  assert.ok(media.paused && !media.muted);
  assert.equal(state.covers, 1);
  assert.equal(state.locks, 0);
});

test('late input cannot renew an expired deadline after sleep', t => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const { state, win, hide } = setup(t, { autoLockDuration: 1 });
  now = 50000;
  win.dispatchEvent(new Event('keydown'));
  now = 85000;
  hide(true);
  assert.equal(state.locks, 0);
  win.dispatchEvent(new Event('pointermove'));
  now = 110000;
  hide(false);
  assert.equal(state.locks, 1);
});

test('blur lock is independent of tab lock and cleaned up', t => {
  const { state, win, hide, dispose } = setup(t, { lockOnWindowBlur: true });
  hide(true);
  assert.equal(state.locks, 0);
  win.dispatchEvent(new Event('blur'));
  assert.equal(state.locks, 1);
  dispose();
  hide(false);
  assert.equal(state.suspended, false);
});

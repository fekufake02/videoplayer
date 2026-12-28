import test from 'node:test';
import assert from 'node:assert/strict';
import { rankedSuggestions, Media, Suggestion } from './suggestions';
import { resumable, readHistory, checkpoint, clearDeviceHistory } from './watchHistory';

test('resume skips accidental starts, completed videos, and live media', () => {
  assert.equal(resumable(1, 100), false);
  assert.equal(resumable(4, 12), true);
  assert.equal(resumable(20, 120), true);
  assert.equal(resumable(100, 100), false);
  assert.equal(resumable(99, 100), false);
  assert.equal(resumable(500, Infinity), false);
});

test('only numeric checkpoints are stored separately per user, with bounded retention', () => {
  const db = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => db.get(key),
    setItem: (key: string, value: string) => db.set(key, value),
    removeItem: (key: string) => db.delete(key),
  }});
  try {
    for (let i=0; i<120; i++) checkpoint('alice', 'vault:' + i, 10, 100);
    checkpoint('bob', 'drive:4', 8, 50);
    assert.equal(Object.keys(readHistory('alice')).length, 100);
    assert.deepEqual(Object.keys(readHistory('bob')['drive:4']).sort(), ['duration','position','updated']);
    clearDeviceHistory('alice');
    assert.deepEqual(readHistory('alice'), {});
    assert.equal(readHistory('bob')['drive:4'].position, 8);
    db.set('vault.playback.v1:alice', 'invalid');
    assert.deepEqual(readHistory('alice'), {});
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('next installment wins, completed videos drop, and private mode ignores prior viewing', () => {
  const current = { _id:'0', title:'Graphs S01E02' } as Media;
  const items: Suggestion[] = ['Graphs S01E01','Graphs S01E03','Graphs S01E04'].map((title,i) =>
    ({ source:'vault', video:{ title, _id:String(i+1), duration:100 } as Media }));
  const history = { 'vault:1':{position:100,duration:100,updated:5}, 'vault:3':{position:20,duration:100,updated:7} };
  const keys = rankedSuggestions(current,items,'Related',history).map(item => item.key);
  assert.deepEqual(keys,['vault:2','vault:3','vault:1']);
  assert.equal(rankedSuggestions(current,items,'Continue',history).length,1);
  assert.equal(rankedSuggestions(current,items,'Continue',history,false).length,0);
  assert.equal(rankedSuggestions(current,items,'Unplayed',history).length,1);
});

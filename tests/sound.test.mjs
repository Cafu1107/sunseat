import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSound, tickPitch } from '../assets/js/sound.js';

function fakeAudio() {
  const log = { contexts: 0, notes: [] };
  class Context {
    constructor() { log.contexts++; this.currentTime = 0; this.state = 'running'; this.destination = {}; }
    createOscillator() {
      const o = { frequency: {}, connect: (n) => n, start: () => log.notes.push(o.frequency.value), stop() {} };
      return o;
    }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (n) => n }; }
    async suspend() { this.state = 'suspended'; }
    async resume() { this.state = 'running'; }
  }
  return { Context, log };
}

test('sounds are off unless asked for, and then no audio engine is even started', () => {
  const { Context, log } = fakeAudio();
  const s = createSound({ Context });
  assert.equal(s.on, false);
  s.tick(1);
  s.badge();
  assert.deepEqual(log, { contexts: 0, notes: [] });
});

test('ticks are spaced out and get higher with more sun', () => {
  const { Context, log } = fakeAudio();
  let time = 0;
  const s = createSound({ on: true, Context, now: () => time });
  s.tick(0);
  s.tick(0); // same moment: skipped
  time += 100;
  s.tick(1);
  assert.equal(log.contexts, 1);
  assert.deepEqual(log.notes, [tickPitch(0), tickPitch(1)]);
  assert.ok(tickPitch(1) > tickPitch(0.5) && tickPitch(0.5) > tickPitch(0));
  assert.equal(tickPitch(undefined), tickPitch(0));
});

test('switching off goes quiet at once, and a browser without Web Audio does not break', () => {
  const { Context, log } = fakeAudio();
  const s = createSound({ on: true, Context });
  s.badge();
  assert.equal(log.notes.length, 3);
  s.on = false;
  s.badge();
  assert.equal(log.notes.length, 3);
  const none = createSound({ on: true, Context: null });
  assert.equal(none.supported, false);
  none.badge();
});

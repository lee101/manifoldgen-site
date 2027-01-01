import { expect, test } from 'bun:test';
import { timeline } from '../lib/bloodshot';
import { TRAILER_EXAMPLES } from '../lib/trailer-examples';

test('six editable shots cover one source exactly', () => {
  const doc = timeline('Red-Kite.mp4', 24, 1280, 720, '3.8333333,6,6.5,12,15');
  expect(doc.clips.map(c => c.in)).toEqual([0,92,144,156,288,360]);
  expect(doc.clips.reduce((total,c) => total + c.duration,0)).toBe(576);
  expect(TRAILER_EXAMPLES['red-kite'].brief.match(/^SHOT \d+ — 5 seconds\./gm)?.length).toBe(6);
});
test('invalid ranges and external sources rejected', () => {
  for (const cuts of ['1,1.001','0','3,2','1,','24','-1','NaN']) {
    expect(() => timeline('cut.mp4',24,1280,720,cuts)).toThrow();
  }
  expect(() => timeline('../cut.mp4',24,1280,720,'')).toThrow();
});

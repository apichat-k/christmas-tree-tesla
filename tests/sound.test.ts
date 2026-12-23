import { describe, expect, it } from 'vitest';
import { Show, type ShowCue } from '../src/show/show';
import { arrange, scale, SONGS } from '../src/sound/score';
import { tree } from './load';

const run = (act: (s: Show) => void, seconds: number, dark = false) => {
  const s = new Show(tree, 0.35), heard: [ShowCue, number][] = [];
  s.resize(1254, 784); if (dark) s.setLamps(false); s.update(0);
  s.cue = (n, v = 0) => heard.push([n, v]);
  act(s);
  for (let t = 0; t < seconds; t += 1 / 60) s.update(1 / 60);
  return { s, heard, n: (k: ShowCue) => heard.filter((h) => h[0] === k).length };
};

describe('เพลง', () => {
  it('ทำนองกับคอร์ดยาวเท่ากันพอดีทุกเพลง และทุกโน้ตอยู่ในคีย์ F', () => {
    for (const song of SONGS) {
      const beats = song.tune.split(/[\s|]+/).filter(Boolean).reduce((s, w) => s + Number(w.split(':')[1]), 0), bars = song.chords.split(' ').length * 3;
      // เพลงที่มีจังหวะยก ห้องสุดท้ายสั้นลงเท่าจังหวะยก
      expect(`${song.name} ${beats}`).toBe(`${song.name} ${bars}`);
      // เส้นห้องต้องตรงทุกสามจังหวะ
      let at = song.pickup ? 3 - song.pickup : 0;
      for (const w of song.tune.split(/\s+/)) if (w === '|') expect(at % 3, `${song.name} ที่จังหวะ ${at}`).toBeCloseTo(0, 5); else at += Number(w.split(':')[1]);
      const { notes, length } = arrange(song);
      expect(notes.every((n) => [0, 2, 4, 5, 7, 9, 10].includes(n.note % 12) && n.t >= 0 && n.t < length)).toBe(true);
      expect(length).toBeGreaterThan(25);
    }
  });
  it('บันไดเสียงเอฟเฟกต์ไล่ขึ้นเสมอ', () => { for (let k = -3; k < 20; k++) expect(scale(k + 1)).toBeGreaterThan(scale(k)); });
});

describe('เสียงตรงกับภาพ', () => {
  it('จุดไฟ: โน้ตไล่ขึ้นครบทุกขั้น จบด้วยเสียงดาวครั้งเดียว ดับไฟไล่ลง', () => {
    const up = run((s) => s.lamps(true), 4, true);
    expect(up.heard.filter((h) => h[0] === 'lamp').map((h) => h[1])).toEqual(Array.from({ length: 12 }, (_, i) => i)); expect(up.n('starlit')).toBe(1); expect(up.heard.at(-1)![0]).toBe('starlit');
    const down = run((s) => s.lamps(false), 4), k = down.heard.map((h) => h[1]);
    expect(down.heard.every((h) => h[0] === 'dark')).toBe(true); expect(k).toEqual([...k].sort((a, b) => b - a)); expect(k.length).toBeGreaterThan(9);
  });
  it('แต่ละท่ามีเสียงของตัวเอง ครั้งเดียวต่อการสั่ง', () => {
    for (const k of ['snow', 'star', 'ribbon', 'heart'] as const) expect(run((s) => s[k](), 5).n(k), k).toBe(1);
    expect(run((s) => s.heart(), 5).n('beat')).toBe(2);
    expect(run((s) => { s.ribbon(); s.ribbon(); }, 1).n('ribbon')).toBe(1);
    expect(run((s) => s.wind(-1, 0, 0.8), 1).heard).toEqual([['wind', -0.8]]);
    const b = run((s) => { s.pickNext(); s.drop(); s.drop(); }, 1); expect([b.n('pick'), b.n('drop')]).toEqual([1, 1]);
    expect(run((s) => s.zoom(5, 0), 2).n('zoom')).toBeGreaterThan(3);
    expect(run((s) => s.push(2), 1).n('turn')).toBeGreaterThan(0);
  });
  it('ปล่อยไว้เฉย ๆ ไม่มีเสียงเอฟเฟกต์', () => expect(run(() => {}, 30).heard).toEqual([]));
});

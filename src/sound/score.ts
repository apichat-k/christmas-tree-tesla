/**
 * เพลงประกอบ: ทำนองคริสต์มาสดั้งเดิมที่เป็นสมบัติสาธารณะแล้ว เรียบเรียงใหม่สำหรับงานนี้ ทุกเพลงอยู่ในคีย์ F
 * จึงเข้ากับเสียงเอฟเฟกต์ซึ่งใช้โน้ตห้าเสียงของคีย์เดียวกัน
 */
export interface Song { name: string; tempo: number; /** จังหวะยกก่อนห้องแรก */ pickup: number; tune: string; chords: string }

const TANNEN_A = 'C5:1 | F5:.75 F5:.25 F5:1 G5:1 | A5:.75 A5:.25 A5:1.5 A5:.5 | G5:.5 A5:.5 Bb5:1 E5:1 | G5:1 F5:1';
const SILENT_A = 'C5:1.5 D5:.5 C5:1 | A4:3';
const NOEL_A = 'A4:.5 G4:.5 | F4:1.5 G4:.5 A4:.5 Bb4:.5 | C5:2 D5:.5 E5:.5 | F5:1 E5:1 D5:1 | C5:2 D5:.5 E5:.5 | F5:1 E5:1 D5:1 | C5:1 D5:1 E5:1 | F5:1 C5:1 Bb4:1 | A4:2';

export const SONGS: Song[] = [
  // O Tannenbaum ทำนองพื้นบ้านเยอรมัน
  { name: 'O Tannenbaum', tempo: 80, pickup: 1,
    tune: `${TANNEN_A} ${TANNEN_A.replace(/F5:1$/, 'F5:1 R:.5 C6:.5')} | C6:.75 A5:.25 D6:1.5 C6:.5 | C6:.75 Bb5:.25 Bb5:1.5 Bb5:.5 | Bb5:.75 G5:.25 C6:1.5 Bb5:.5 | Bb5:.75 A5:.25 A5:1 ${TANNEN_A}`,
    chords: 'F F C7 F F F C7 F F Gm C7 F F F C7 F' },
  // Stille Nacht โดย Franz Xaver Gruber (1818)
  { name: 'Silent Night', tempo: 74, pickup: 0,
    tune: `${SILENT_A} | ${SILENT_A} | G5:2 G5:1 | E5:3 | F5:2 F5:1 | C5:3 | D5:2 D5:1 | F5:1.5 E5:.5 D5:1 | ${SILENT_A} | D5:2 D5:1 | F5:1.5 E5:.5 D5:1 | ${SILENT_A} | G5:2 G5:1 | Bb5:1.5 G5:.5 E5:1 | F5:3 | A5:3 | F5:1 C5:1 A4:1 | C5:1.5 Bb4:.5 G4:1 | F4:3 | F4:3`,
    chords: 'F F F F C7 C7 F F Bb Bb F F Bb Bb F F C7 C7 F F F C7 F F' },
  // The First Nowell ทำนองพื้นบ้านอังกฤษ
  { name: 'The First Nowell', tempo: 88, pickup: 1,
    tune: `${NOEL_A} ${NOEL_A} A4:.5 G4:.5 | F4:1.5 G4:.5 A4:.5 Bb4:.5 | C5:2 F5:.5 E5:.5 | D5:2 D5:1 | C5:3 | F5:1 E5:1 D5:1 | C5:1 D5:1 E5:1 | F5:1 C5:1 Bb4:1 | A4:2`,
    chords: 'F F Bb F Bb C F F F F Bb F Bb C F F F F Bb F Bb C F F' },
];

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const midi = (n: string) => { const m = /^([A-G])(b|#)?(\d)$/.exec(n)!; return NAMES[m[1]!]! + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0) + 12 * (Number(m[3]) + 1); };
export const hertz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** เสียงต่ำสุดก่อน แล้วโน้ตของคอร์ดในช่วงกลาง */
const CHORD: Record<string, number[]> = {
  F: [41, 57, 60, 65], Gm: [43, 58, 62, 67], C7: [36, 58, 60, 64], C: [36, 55, 60, 64], Bb: [46, 58, 62, 65],
};

export interface Note { /** วินาทีจากต้นเพลง */ t: number; kind: 'tune' | 'pluck' | 'bass' | 'pad'; note: number; length: number; level: number }

/** แปลงเพลงเป็นรายการโน้ตเรียงเวลา พร้อมความยาวทั้งเพลง ทุกเพลงสามจังหวะ */
export function arrange(song: Song): { notes: Note[]; length: number } {
  const beat = 60 / song.tempo, notes: Note[] = [], first = song.pickup ? 3 - song.pickup : 0, bars = song.chords.split(' ');
  let at = first;
  for (const word of song.tune.split(/[\s|]+/).filter(Boolean)) {
    const [name, len] = word.split(':') as [string, string], n = Number(len);
    if (name !== 'R') notes.push({ t: at * beat, kind: 'tune', note: midi(name), length: n * beat, level: at % 3 === 0 ? 1 : 0.82 });
    at += n;
  }
  bars.forEach((name, i) => {
    const [low, ...mid] = CHORD[name]!, b = (i * 3 + (song.pickup ? 3 : 0)) * beat;
    notes.push({ t: b, kind: 'bass', note: low!, length: 3 * beat, level: 1 });
    for (const m of mid) notes.push({ t: b, kind: 'pad', note: m, length: 3 * beat, level: 1 });
    // พิณแยกคอร์ดเบา ๆ ห้องเว้นห้องสลับทิศ ไม่ให้ซ้ำเดิม
    const walk = i % 2 ? [mid[2]!, mid[1]!, mid[0]!, mid[1]!] : [mid[0]!, mid[1]!, mid[2]!, mid[1]! + 12];
    // ห้องสุดท้ายปล่อยให้เสียงจางไปเอง
    (i < bars.length - 1 ? [0.5, 1, 1.5, 2] : [0.5, 1]).forEach((k, j) => notes.push({ t: b + k * beat, kind: 'pluck', note: walk[j]!, length: beat, level: j % 2 ? 0.8 : 0.62 }));
  });
  const from = Math.min(...notes.map((n) => n.t));
  for (const n of notes) n.t -= from;
  notes.sort((a, b) => a.t - b.t);
  return { notes, length: (at * beat) - from };
}

/** บันไดห้าเสียงของ F ไล่ขึ้นจากโน้ตที่ k = 0 คือ F4 */
export const scale = (k: number) => { const S = [0, 2, 4, 7, 9], o = Math.floor(k / 5); return 65 + S[k - o * 5]! + 12 * o; };

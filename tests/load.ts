import { readFileSync } from 'node:fs';
import { parseTree } from '../src/tree/format';
const raw = readFileSync(new URL('../public/tree.bin', import.meta.url));
export const tree = parseTree(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer);

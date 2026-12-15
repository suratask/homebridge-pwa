// Turns the coloured terminal output Homebridge writes into plain segments.

export interface Segment { text: string; color?: string }

const colors: Record<number, string> = {
  30: 'gray', 90: 'gray', 31: 'red', 91: 'red', 32: 'green', 92: 'green', 33: 'yellow', 93: 'yellow',
  34: 'blue', 94: 'blue', 35: 'magenta', 95: 'magenta', 36: 'cyan', 96: 'cyan'
};

// Colour codes are kept; cursor moves and other terminal controls are dropped.
const OTHER = /\x1b\[[0-9;?]*[A-La-ln-z]|\x1b\][^\x07]*\x07|\x1b[()][A-Z0-9]/g;
const SGR = /\x1b\[([0-9;]*)m/g;

export function stripAnsi(s: string): string {
  return s.replace(OTHER, '').replace(SGR, '').replace(/\r/g, '');
}

export function parseLine(line: string): Segment[] {
  const clean = line.replace(OTHER, '');
  const out: Segment[] = [];
  let color: string | undefined;
  let last = 0;
  for (const m of clean.matchAll(SGR)) {
    if (m.index! > last) out.push({ text: clean.slice(last, m.index), color });
    for (const code of m[1].split(';').map(Number)) {
      if (code === 0 || code === 39 || m[1] === '') color = undefined;
      else if (colors[code]) color = colors[code];
    }
    last = m.index! + m[0].length;
  }
  if (last < clean.length) out.push({ text: clean.slice(last), color });
  return out.filter((s) => s.text.length);
}

export type Level = 'error' | 'warn' | 'info';

export function levelOf(segments: Segment[]): Level {
  if (segments.some((s) => s.color === 'red')) return 'error';
  if (segments.some((s) => s.color === 'yellow')) return 'warn';
  const text = segments.map((s) => s.text).join('');
  if (/\b(error|failed|exception)\b/i.test(text)) return 'error';
  if (/\bwarn(ing)?\b/i.test(text)) return 'warn';
  return 'info';
}

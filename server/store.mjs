// Small JSON files in the app's data folder, readable only by the user running the app.
import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  file(name) { return path.join(this.dir, name); }

  read(name, fallback) {
    try { return JSON.parse(fs.readFileSync(this.file(name), 'utf8')); } catch { return fallback; }
  }

  /** Written to a temporary file first, so a power cut can't leave half a file. */
  write(name, value) { this.writeText(name, JSON.stringify(value)); }

  writeText(name, text) {
    const tmp = `${this.file(name)}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, this.file(name));
  }
}

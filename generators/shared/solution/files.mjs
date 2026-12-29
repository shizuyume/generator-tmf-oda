import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sha = (content) => crypto.createHash('sha256').update(content).digest('hex');
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file) : null);

/**
 * Files that a step makes and owns, below a folder. One that somebody changed by hand is a conflict, and
 * is left alone unless force is given; one that is no longer made is removed. The Go module has the same rule
 * (be-go/internal/write).
 */
export class Files {
  /**
   * @param {string} dir
   * @param {Map<string, string | Buffer>} made  path below dir, with / → content
   * @param {Record<string, string>} known       path → sha256 of what was written the last time
   */
  constructor(dir, made, known = {}, { force = false } = {}) {
    Object.assign(this, { dir, made, written: [], unchanged: 0, removed: [], conflicts: [], hashes: {} });
    const mine = (name, now) => now === null || force || known[name] === sha(now);
    for (const [name, content] of made) {
      const now = read(path.join(dir, name));
      this.hashes[name] = sha(content);
      if (now && sha(now) === this.hashes[name]) this.unchanged += 1;
      else (mine(name, now) ? this.written : this.conflicts).push(name);
    }
    for (const name of Object.keys(known)) {
      const now = made.has(name) ? null : read(path.join(dir, name));
      if (now) (mine(name, now) ? this.removed : this.conflicts).push(name);
    }
  }

  /** Writes them. @returns what to remember for the next time */
  write() {
    for (const name of this.written) {
      const file = path.join(this.dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.new`, this.made.get(name));
      fs.renameSync(`${file}.new`, file); // whole, or not at all
    }
    for (const name of this.removed) {
      fs.rmSync(path.join(this.dir, name));
      for (let at = path.dirname(path.join(this.dir, name)); at !== this.dir && !fs.readdirSync(at).length; at = path.dirname(at)) fs.rmdirSync(at);
    }
    return this.hashes;
  }
}

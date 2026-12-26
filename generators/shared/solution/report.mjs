import path from 'node:path';

/** What was found in the files of a solution: each with its file, line, and how to make it right. */
export class Report {
  constructor(dir) {
    this.dir = dir;
    this.problems = [];
    this.warnings = [];
  }

  /** A reporter for one file. line turns a JSON pointer into a line. */
  of(file, line) {
    const name = path.relative(this.dir, file).split(path.sep).join('/') || path.basename(file);
    const add = (list) => (pointer, what, fix = '') => {
      const found = { file: name, line: line(pointer), what, fix };
      if (!list.some((x) => x.file === found.file && x.line === found.line && x.what === what)) list.push(found);
    };
    return { say: add(this.problems), warn: add(this.warnings) };
  }
}

const byPlace = (a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1);

/** The report as people read it: one paragraph each, in the order of the files. */
export function written({ problems, warnings }) {
  const one = (x, kind) => [`${x.file}:${x.line}  ${kind}${x.what}`, ...(x.fix ? [`    Perbaikan: ${x.fix}`] : [])];
  return [...[...problems].sort(byPlace).flatMap((x) => one(x, '')), ...[...warnings].sort(byPlace).flatMap((x) => one(x, 'peringatan: '))].join('\n');
}

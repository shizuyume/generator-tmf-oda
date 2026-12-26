import yaml from 'js-yaml';

/** A key as a part of a JSON pointer. */
export const part = (key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1');

/** What js-yaml makes of a node, with the line it starts at and the nodes it was made from. */
class Node {
  constructor(line) {
    this.line = line;
    this.children = [];
    this.result = undefined;
  }
}

/** js-yaml first takes a scalar or a `{ … }` for a key, and then for the value: the same node twice. */
function inner(node) {
  let n = node;
  while (n.children.length === 1 && Object.is(n.children[0].result, n.result)) [n] = n.children;
  return n;
}

function index(node, data, pointer, lines) {
  lines.set(pointer, lines.get(pointer) ?? node.line);
  const { children } = inner(node);
  if (Array.isArray(data)) {
    children.forEach((child, i) => index(child, data[i], `${pointer}/${i}`, lines));
  } else if (data && typeof data === 'object') {
    for (let i = 0; i + 1 < children.length; i += 2) {
      const key = inner(children[i]).result;
      const at = `${pointer}/${part(key)}`;
      lines.set(at, children[i].line); // that of the key, not of what follows it
      index(children[i + 1], data[key], at, lines);
    }
  }
}

/**
 * Reads YAML and remembers where everything is.
 *
 * @returns {{ data: any, line: (pointer: string) => number }} line: of what a JSON pointer leads to, or of
 *   the nearest thing around it when there is nothing
 * @throws a YAMLException, with mark.line counted from 0
 */
export function readYaml(text) {
  const top = new Node(1);
  const open = [top];
  const data = yaml.load(text, {
    schema: yaml.CORE_SCHEMA, // a day without quotes stays the text it is
    listener(event, state) {
      if (event === 'open') {
        const node = new Node(state.line + 1);
        open.at(-1).children.push(node);
        open.push(node);
      } else {
        open.pop().result = state.result;
      }
    },
  });
  const lines = new Map();
  if (top.children.length) index(top.children[0], data, '', lines);
  return {
    data,
    line(pointer) {
      for (let at = pointer; ; at = at.slice(0, at.lastIndexOf('/'))) {
        if (lines.has(at)) return lines.get(at);
        if (!at) return 1;
      }
    },
  };
}

// Literals of the TMF630 `filter=` language (JSONPath): $[?(@.name=~/fibre/i && @.state=='active')].

/** `=~ /…/` takes literal text: every pattern character (and the delimiter) is escaped. */
export function regexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, (c) => `\\${c}`);
}

export const quoted = (s: string) => `'${s.replace(/[\\']/g, (c) => `\\${c}`)}'`;

/** The attribute has exactly one of these values. */
export function isOneOf(attribute: string, values: (string | number | boolean)[]): string {
  const tests = values.map((v) => `@.${attribute}==${typeof v === 'string' ? quoted(v) : v}`);
  return tests.length > 1 ? `(${tests.join(' || ')})` : tests[0];
}

/** The attribute contains the text, in any case. */
export const contains = (attribute: string, text: string) => `@.${attribute}=~/${regexLiteral(text)}/i`;

// Literals of the TMF630 `filter=` language (JSONPath): $[?(@.name=~/fibre/i && @.state=='active')].

/** `=~ /…/` takes literal text: every pattern character (and the delimiter) is escaped. */
export function regexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, (c) => `\\${c}`);
}

export const quoted = (s: string) => `'${s.replace(/[\\']/g, (c) => `\\${c}`)}'`;

/** The attribute contains the text, in any case. */
export const contains = (attribute: string, text: string) => `@.${attribute}=~/${regexLiteral(text)}/i`;

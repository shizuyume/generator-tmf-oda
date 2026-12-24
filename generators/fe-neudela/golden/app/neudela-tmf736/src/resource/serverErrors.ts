import { ApiError } from '../service';
import { TEXT } from '../text';

// What the service refused, back on the fields the user can correct. The generated Go services list the
// problems one by one (`errors`); others answer 400 with all of them in one message, each naming its attribute:
//   "name is required; policy[1].id must be a string"
// and 422 with the relations that no longer exist:
//   "[productSpecification references spec-9, which does not exist]"

export interface ServerProblem {
  /** Attribute path in the request, `policy[1].id`; '' when the message names none. */
  attribute: string;
  message: string;
}

const NAME = '@?[A-Za-z_]\\w*';
const ATTRIBUTE = new RegExp(`^(${NAME}(?:\\[\\d+\\])*(?:\\.(?:${NAME}|\\d+)(?:\\[\\d+\\])*)*) (.+)$`);

/** The complaint in the words of a form; the service's own words when they are none of the usual ones. */
function inWords(problem: string): string {
  if (/^(is required|must not be null|should not be (empty|null))/.test(problem)) return TEXT.form.required;
  if (/^is already used by another /.test(problem)) return TEXT.form.taken;
  if (/^references .+ does not exist$/.test(problem)) return TEXT.form.gone;
  const atLeast = /^must contain at least (\d+)/.exec(problem);
  if (atLeast) return TEXT.form.atLeast(Number(atLeast[1]));
  const oneOf = /^must be one of(?: the following values)?: (.+)$/.exec(problem);
  if (oneOf) return TEXT.form.oneOf(oneOf[1]);
  return `${problem.charAt(0).toUpperCase()}${problem.slice(1)}${/[.!?]$/.test(problem) ? '' : '.'}`;
}

/** The problems a 400 / 422 names; [] for any other error. */
export function serverProblems(error: unknown): ServerProblem[] {
  if (!(error instanceof ApiError)) return [];
  if (error.problems) return error.problems.map((p) => ({ attribute: p.path, message: inWords(p.message) }));
  if (!['validation', 'missing-reference'].includes(error.kind) || !error.detail) return [];
  const detail = error.detail.replace(/^\[(.*)\]$/s, '$1').replace(/(does not exist) (?=\S)/g, '$1; ');
  return detail.split(/;\s+/).filter(Boolean).map((part) => {
    const m = ATTRIBUTE.exec(part);
    // class-validator counts elements as `policy.0.id`
    return m
      ? { attribute: m[1].replace(/\.(\d+)(?=\.|$)/g, '[$1]'), message: inWords(m[2]) }
      : { attribute: '', message: inWords(part) };
  });
}

/** The form field a problem belongs to: the attribute itself, else what contains it; undefined when the form has neither. */
export function fieldFor(attribute: string, paths: Map<string, string>): string | undefined {
  let path = attribute;
  while (path) {
    const field = paths.get(path);
    if (field) return field;
    path = path.replace(/(\[\d+\]|\.?[^.[\]]+)$/, '');
  }
  return undefined;
}

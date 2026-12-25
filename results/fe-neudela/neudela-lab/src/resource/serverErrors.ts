import { ApiError } from '../service';
import { TEXT } from '../text';
import { tooHigh, tooLow } from './rules';

// What the service refused, back on the fields the user can correct. The generated Go services list the
// problems one by one (`errors`), each with a code the app has words for; others answer 400 with all of
// them in one message, each naming its attribute:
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

type Params = Record<string, string>;

/** By its code, what is wrong with a value: of an attribute, or of an answer in a form made from records (generators/be-go/docs/app-contract.md, 8). */
const BY_CODE: Record<string, (params: Params) => string> = {
  required: () => TEXT.form.required,
  type: ({ type }) => ({ number: TEXT.form.number, decimal: TEXT.form.number, rating: TEXT.form.wholeNumber, date: TEXT.form.dayWanted, time: TEXT.form.hourWanted, date_time: TEXT.form.momentWanted })[type] ?? TEXT.form.unfit,
  option: () => TEXT.form.option,
  'min-length': ({ min }) => TEXT.form.minLength(Number(min)),
  'max-length': ({ max }) => TEXT.form.maxLength(Number(max)),
  min: ({ min }) => tooLow(min),
  max: ({ max }) => tooHigh(max),
  decimals: ({ max }) => TEXT.form.decimals(Number(max)),
  format: () => TEXT.form.wrongForm,
  'items-min': ({ min }) => TEXT.form.atLeast(Number(min)),
  'items-max': ({ max }) => TEXT.form.atMost(Number(max)),
  'choices-min': ({ min }) => TEXT.form.chooseAtLeast(Number(min)),
  'choices-max': ({ max }) => TEXT.form.chooseAtMost(Number(max)),
  'files-min': ({ min }) => TEXT.form.filesAtLeast(Number(min)),
  'files-max': ({ max }) => TEXT.form.filesAtMost(Number(max)),
  taken: () => TEXT.form.taken,
  reference: () => TEXT.form.gone,
  choice: () => TEXT.form.notAnOption,
  able: () => TEXT.form.notAble,
  place: () => TEXT.form.outside,
  checker: () => TEXT.form.noChecker,
  status: () => TEXT.form.fixed,
};

/** What is wrong, in the words and the language of the app; without a code it knows, in those of the service. */
export function problemText({ code = '', params = {}, message = '' }: { code?: string; params?: Params; message?: string }): string {
  return Object.hasOwn(BY_CODE, code) ? BY_CODE[code](params) : inWords(message);
}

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
  if (error.problems) return error.problems.map((p) => ({ attribute: p.path, message: problemText(p) }));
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

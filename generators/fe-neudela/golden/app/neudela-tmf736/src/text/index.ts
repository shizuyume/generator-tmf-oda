// What the app itself says, in one place: the wording stays consistent, and another language is one
// more file. Texts about a resource ("Create product offering") come from its config; the page about
// the API is for developers and has its own. The parts of the app that only some services have
// (src/session, src/access, src/fill, src/builder) keep their words next to them, with pick().

import { LANG } from '../app/env';
import { EN } from './en';
import { ID } from './id';

export { capital } from './capital';

/** The words in the language of the app. */
export const pick = <T>({ en, id }: { en: T; id: T }): T => (LANG === 'id' ? id : en);

export const TEXT = pick({ en: EN, id: ID });

/** Something a person has to change. `at` is a JSON pointer, relative to what was looked at. */
export class Refusal extends Error {
  constructor(what, fix = '', at = '') {
    super(what);
    Object.assign(this, { what, fix, at });
  }
}

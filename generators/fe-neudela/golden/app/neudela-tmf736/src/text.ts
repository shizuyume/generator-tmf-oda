// What the app itself says, in one place: the wording stays consistent, and another language is one
// more file. Texts about a resource ("Create product offering") come from its config.

export const TEXT = {
  /** An API request failed: one sentence on what happened and what to do next. */
  errors: {
    validation: 'Some values were not accepted. Check them and try again.',
    exists: 'A record with these details already exists.',
    modified: 'Someone else changed this record in the meantime. Reload it and try again.',
    'in-use': 'This record is still used elsewhere, so it can’t be changed or removed.',
    'missing-reference': 'A record you picked no longer exists. Pick another one.',
    unauthorized: 'The app could not identify itself to the service. Ask your administrator to check its access.',
    forbidden: 'You don’t have permission to do this. Ask your administrator if you need it.',
    'not-found': 'This record no longer exists. It may have been deleted.',
    'rate-limited': 'Too many requests at once. Wait a moment and try again.',
    unavailable: 'The service is temporarily unavailable. Try again in a few minutes.',
    timeout: 'The service took too long to answer. Try again.',
    'timeout-saving': 'The service didn’t answer in time, so it’s unclear whether this was saved. Check the record before trying again.',
    network: 'Couldn’t reach the service. Check your connection and try again.',
    unexpected: 'The service ran into a problem. Try again in a moment.',
  },
  /** Appended to an unexpected error, for whoever has to find it in the service's log. */
  errorReference: (id: string) => `Reference for support: ${id}`,

  form: {
    /** The API refused a value, in the words of a form. */
    required: 'This field is required.',
    gone: 'This record no longer exists. Pick another one.',
    atLeast: (n: number) => `Add at least ${n}.`,
    oneOf: (values: string) => `Choose one of: ${values}.`,
    notAccepted: 'The service didn’t accept this:',
    fixFields: 'Fields with errors are outlined in red.',
    notKept: (names: string) => `Saved, but the service didn’t keep: ${names}.`,
  },

  conflict: {
    title: 'Someone else changed this record',
    body: 'These fields were changed after you opened the form. Choose which version to keep; your other changes are saved either way.',
    yours: 'Yours',
    theirs: 'Theirs',
    empty: 'Empty',
    keepMine: 'Keep mine',
    keepTheirs: 'Keep theirs',
    back: 'Back to the form',
  },
};

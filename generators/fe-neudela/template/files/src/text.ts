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

    /** A value outside what the field accepts. */
    url: 'Enter a full http(s) URL, e.g. https://example.com/path.',
    number: 'Enter a number.',
    wholeNumber: 'Enter a whole number.',
    jsonList: 'Enter a JSON list, e.g. ["a", "b"].',
    jsonObject: 'Enter a JSON object, e.g. { "key": "value" }.',
    minLength: (min: number) => `Use at least ${min} characters.`,
    maxLength: (max: number, over: number) => `Use ${max} characters or fewer (${over} too many).`,
    charactersLeft: (n: number) => (n === 1 ? '1 character left' : `${n} characters left`),
    min: (min: string) => `Enter ${min} or more.`,
    max: (max: string) => `Enter ${max} or less.`,
    between: (min: string, max: string) => `Enter a number from ${min} to ${max}.`,
    earliest: (day: string) => `Choose ${day} or later.`,
    latest: (day: string) => `Choose ${day} or earlier.`,
    today: 'today',
    notBefore: (label: string) => `This can’t come before “${label}”.`,
    notBelow: (label: string) => `This can’t be lower than “${label}”.`,
    atMost: (n: number) => `Keep at most ${n}.`,
    leastHint: (n: number) => (n === 1 ? 'At least one' : `At least ${n}`),
    full: (n: number) => (n === 1 ? 'Only one can be added.' : `No more than ${n} can be added.`),

    /** Choosing one of a few. */
    choose: 'Choose one',
    clear: 'Clear',
    yes: 'Yes',
    no: 'No',

    /** The same thing twice in one list. */
    alreadyAdded: 'Already added',
    sameAs: (n: number) => `Same as entry ${n}. Change or remove one of them.`,
    repeated: 'An entry is listed more than once.',
  },

  /** The Overview arranged in spec/layout.yaml, where a block has no title of its own. */
  home: {
    by: (records: string, attribute: string) => `${records} by ${attribute}`,
    recent: (records: string) => `Recently changed ${records}`,
    latest: (records: string) => `Latest ${records}`,
    links: 'Shortcuts',
    notSet: 'Not set',
    other: 'Other',
    /** Read out for one bar: "Active: 12 of 17 product offerings". */
    share: (value: string, count: string, total: string, records: string) => `${value}: ${count} of ${total} ${records}`,
    percent: (percent: string, total: string) => `${percent} of ${total}`,
    noRecords: (records: string) => `No ${records} yet.`,
    uncounted: 'Couldn’t be counted',
    retry: 'Try again',
  },

  /** A component of src/custom broke. */
  custom: {
    failed: 'This part of the page could not be shown.',
    retry: 'Try again',
  },

  /** Another record has the same value in a field that should tell records apart. */
  twin: {
    taken: (noun: string, label: string) => `Another ${noun} already has this ${label}.`,
    title: (noun: string) => `This ${noun} may already exist`,
    body: (label: string) => `The same ${label} is already in use:`,
    back: 'Back to the form',
    saveAnyway: 'Save anyway',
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

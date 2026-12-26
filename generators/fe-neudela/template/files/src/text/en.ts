// What the app itself says in English (index.ts picks the language).

import { capital } from './capital';

export const EN = {
  shell: {
    skip: 'Skip to content',
    menu: 'Main',
    darkMode: 'Dark mode',
    theme: 'Theme',
    aboutApi: 'About this API',
    signOut: 'Sign out',
  },

  /** The user was signed out while the app was open. */
  session: {
    title: 'Your session has ended',
    body: 'Sign in again in a new tab, then come back here. Everything on this page stays as it is.',
    still: 'You are not signed in yet. Sign in in a new tab, then come back here.',
    signIn: 'Sign in again',
    goOn: 'I have signed in',
  },

  /** An address the app does not have. */
  notFound: {
    title: 'Page not found',
    body: 'There is nothing at this address. The link may be old or incomplete.',
    home: 'Go to the Overview',
  },

  /** Asked before a form with unsaved changes is left. */
  leave: {
    title: 'Discard your changes?',
    body: 'What you entered in this form has not been saved.',
    stay: 'Keep editing',
    leave: 'Discard changes',
  },

  /** What neudela only says in English. */
  dialog: {
    close: 'Close dialog',
    dismiss: 'Dismiss alert',
  },

  /** A page that is still coming, or that broke. */
  page: {
    loading: 'Loading…',
    failed: 'This page could not be shown',
    help: 'Try again. If it keeps happening, reload the page.',
  },

  /** Something could not be read or done. */
  problems: {
    failed: 'Something went wrong',
    notLoaded: (what: string) => `${capital(what)} could not be loaded`,
    notRefreshed: 'Refresh failed',
    noSuchList: (records: string) => `The service doesn’t have any list of ${records}. Ask your administrator whether the app is connected to the right one.`,
    notAllowed: (records: string) => `You don’t have permission to see ${records}. Ask your administrator if you need it.`,
    /** One record in the place of `records`. */
    this: (record: string) => `this ${record}`,
    retry: 'Try again',
  },

  list: {
    number: 'No',
    actions: 'Actions',
    actionsFor: (record: string) => `Actions for ${record}`,
    search: 'Search records in table',
    clearSearch: 'Clear search',
    sortBy: (attribute?: string) => (attribute ? `Sort By: ${attribute}` : 'Sort By'),
    sortedBy: (attribute: string, descending: boolean) => `Sort By: ${attribute}, ${descending ? 'descending' : 'ascending'}`,
    refresh: 'Refresh',
    select: (record: string) => `Select ${record}`,
    selected: (n: number) => `${n} selected`,
    clearSelection: 'Clear',
    contains: (attribute: string) => `${attribute} contains`,
    is: (attribute: string) => `${attribute} is`,
    or: ' or ',
    filteredBy: 'Filtered by',
    removeFilter: (filter: string) => `Remove filter: ${filter}`,
    clearAll: 'Clear all',
    noMatch: (records: string, what: string) => `No ${records} match ${what}`,
    thisFilter: 'this filter',
    theseFilters: 'these filters',
    otherWords: 'Try adjusting your keywords.',
    fewerFilters: 'Remove a filter chip or clear them all to see the full list.',
    clearSearchAndFilters: 'Clear search and filters',
  },

  /** The filters of a list while they are being put together. */
  filters: {
    title: 'Filters',
    open: (n: number) => (n > 0 ? `Filter · ${n}` : 'Filter'),
    where: 'Where',
    and: 'and',
    attribute: (n: number) => `Filter ${n} field`,
    contains: 'contains',
    between: 'is between',
    oneOf: 'is one of',
    choose: 'Choose',
    value: (attribute: string) => `Type ${attribute.toLowerCase()}`,
    period: 'Select a date range',
    periodOf: (attribute: string) => `${attribute} between`,
    remove: (attribute: string) => `Remove ${attribute} filter`,
    removeThis: 'Remove condition',
    none: 'No conditions — Apply shows every record.',
    add: 'Add filter',
    apply: 'Apply filters',
  },

  pages: {
    label: 'Table pagination',
    size: 'Rows per page',
    range: (from: string, to: string, total: string) => `${from}–${to} of ${total}`,
    page: (n: number) => `Page ${n}`,
    previous: 'Previous',
    previousPage: 'Previous page',
    next: 'Next',
    nextPage: 'Next page',
  },

  dates: {
    from: (day: string) => `from ${day}`,
    until: (day: string) => `until ${day}`,
    any: 'any date',
  },

  record: {
    backToList: 'Back to list',
    backTo: (record: string) => `Back to ${record}`,
    edit: 'Edit',
    aside: 'Record details',
    copyId: 'Copy ID',
    copied: 'Copied',
    copiedToClipboard: 'Copied to clipboard',
    viewAll: 'View all',
    viewAllOf: (records: string) => `View all ${records}`,
    none: (records: string) => `No ${records}.`,
    nothingFor: 'Nothing recorded for',
    /** After the first entries of a list. */
    more: (n: number) => `+${n} more`,
    noMatch: (query: string) => `Nothing matches “${query}”.`,
    view: 'View mode',
    cards: 'Card view',
    table: 'Table view',
  },

  /** Picking a related record. */
  lookup: {
    loading: 'Loading options…',
    searching: (query: string) => `Searching “${query}”…`,
    noMatch: (query: string) => `No matches for “${query}”.`,
    none: 'There is nothing to choose from yet.',
    noneFits: 'Nothing goes with what you have chosen in the other fields.',
    first: (labels: string[]) => `Choose first: ${labels.join(', ')}.`,
    emptied: 'Emptied, because it doesn’t go with what you have just chosen.',
    more: (n: number) => `Showing the first ${n} — type to search for more.`,
    clear: (label: string) => `Clear ${label}`,
    failed: 'Options could not be loaded.',
    notLoaded: (records: string, why: string) => `Couldn't load ${records}. ${why}`,
    notConnected: (records: string, service: string) => `Couldn't load ${records} — the ${service} service isn't connected yet.`,
    unavailable: (records: string, service: string) => `Couldn't load ${records} — the ${service} service is unavailable. Reopen the form to try again.`,
  },

  /** An API request failed: one sentence on what happened and what to do next. */
  errors: {
    validation: 'Some values were not accepted. Check them and try again.',
    exists: 'A record with these details already exists.',
    modified: 'Someone else changed this record in the meantime. Reload it and try again.',
    'in-use': 'This record is still used elsewhere, so it can’t be changed or removed.',
    'missing-reference': 'A record you picked no longer exists. Pick another one.',
    'signed-out': 'You are no longer signed in. Sign in again, then try once more.',
    unauthorized: 'The app could not identify itself to the service. Ask your administrator to check its access.',
    forbidden: 'You don’t have permission to do this. Ask your administrator if you need it.',
    'not-found': 'This record no longer exists. It may have been deleted.',
    'rate-limited': 'Too many requests at once. Wait a moment and try again.',
    unavailable: 'The service is temporarily unavailable. Try again in a few minutes.',
    timeout: 'The service took too long to answer. Try again.',
    'timeout-saving': 'The service didn’t answer in time, so it’s unclear whether this was saved. Check the record before trying again.',
    'timeout-saving-again': 'The service didn’t answer in time. Save again: nothing will be stored twice.',
    network: 'Couldn’t reach the service. Check your connection and try again.',
    unexpected: 'The service ran into a problem. Try again in a moment.',
  },
  /** Appended to an unexpected error, for whoever has to find it in the service's log. */
  errorReference: (id: string) => `Reference for support: ${id}`,

  form: {
    cancel: 'Cancel',
    back: 'Back',
    next: 'Next',
    optional: 'Optional',
    mandatory: 'Required',
    /** Read out for a field that has to be filled in. */
    mandatoryLabel: (label: string) => `${label} (required)`,
    value: 'Value',
    sections: 'Form sections',
    /** After a number, on the tab of a section. */
    errors: (n: number): string => (n === 1 ? 'error' : 'errors'),
    /** The section of the fields that are no object and no list. */
    general: 'General',
    /** The section of fields the layout gave no place. */
    otherFields: 'Other',
    details: 'Details',
    remove: 'Remove',
    oneRequired: 'At least one is required',
    needAttention: (n: number) => `${n} ${n === 1 ? 'field needs' : 'fields need'} attention`,

    /** The API refused a value, in the words of a form (resource/serverErrors.ts). */
    required: 'This field is required.',
    taken: 'Another record already has this value.',
    gone: 'This record no longer exists. Pick another one.',
    notAnOption: 'This can’t be chosen here. Pick another one.',
    notAble: 'This person can’t do it yet. Check their role and where it applies.',
    outside: 'This is outside what you are responsible for. Pick another one.',
    noChecker: 'Nobody else can check this work there yet. Give somebody the role for it first.',
    fixed: 'This can’t be changed any more.',
    unfit: 'This value doesn’t fit here.',
    wrongForm: 'This isn’t written the way it has to be.',
    atLeast: (n: number) => `Add at least ${n}.`,
    chooseAtLeast: (n: number) => `Choose at least ${n}.`,
    chooseAtMost: (n: number) => `Choose at most ${n}.`,
    decimals: (n: number) => (n === 0 ? 'Enter a whole number.' : `Use at most ${n} decimal${n === 1 ? '' : 's'}.`),
    filesAtLeast: (n: number) => `Add at least ${n} file${n === 1 ? '' : 's'}.`,
    filesAtMost: (n: number) => `Keep at most ${n} file${n === 1 ? '' : 's'}.`,
    option: 'Choose one of the options.',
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
    maxLength: (max: number, over = 0) => `Use ${max} characters or fewer${over > 0 ? ` (${over} too many)` : ''}.`,
    charactersLeft: (n: number) => (n === 1 ? '1 character left' : `${n} characters left`),
    min: (min: string) => `Enter ${min} or more.`,
    max: (max: string) => `Enter ${max} or less.`,
    between: (min: string, max: string) => `Enter a number from ${min} to ${max}.`,
    earliest: (day: string) => `Choose ${day} or later.`,
    latest: (day: string) => `Choose ${day} or earlier.`,
    today: 'today',
    now: 'now',
    dayWanted: 'Choose a day.',
    hourWanted: 'Enter a time, e.g. 06:00.',
    momentWanted: 'Choose a day and enter a time.',
    hourMissing: 'Enter the time as well, e.g. 06:00.',
    dayMissing: 'Choose the day as well.',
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
    /** What was chosen came from another list of the form, and was taken out there. */
    entryGone: 'What was chosen here is no longer in the list. Choose again.',

    /** Choosing several. */
    chooseSome: 'Choose one or more',
    chosen: (label: string) => `${label}: chosen`,
    removeChosen: (name: string) => `Remove ${name}`,

    /** A point in time: its two fields, and what each is read out as. */
    hour: 'Time',
    hourFormat: 'hh:mm',
    dayOf: (label: string) => `${label}: day`,
    hourOf: (label: string) => `${label}: time`,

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
    tooMany: (most: number) => `More than ${most} records: too many to add up here`,
    asTable: (title: string) => `${title}, as a table`,
    period: 'Period',
    value: 'Value',
    partOf: (part: string, all: string) => `${part} of ${all}`,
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

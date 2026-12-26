// words.mjs — what the generator of a portal says besides src/words.mjs, in the languages an app can have.
// Nothing in here is about one app: what records are called comes from their component.
const EN = {
  home: 'Overview',
  tasks: 'My tasks',
  runs: 'All processes',
  flows: 'Flows',
  search: 'Search',
  menu: 'Menu',
  caption: 'Portal',
  description: (title) => `${title}, all of it in one place`,
  groups: { work: 'Processes', people: 'Users and rights' },
  start: (label) => `${label}, from`,
  end: (label) => `${label}, until`,
  inUnit: (label, unit) => `${label} (${unit})`,
  or: ' or ',
  look: (labels) => `Search by ${labels.join(' or ')}`,
  done: (label) => `Done: ${label.charAt(0).toLowerCase()}${label.slice(1)}.`,
  proxy: 'Where the services answer (its entry). Read by vite.config.ts only.',
  base: 'Base URL in front of every address of a service. Empty = same origin.',
};

const ID = {
  home: 'Beranda',
  tasks: 'Tugas saya',
  runs: 'Semua proses',
  flows: 'Alur',
  search: 'Cari',
  menu: 'Menu',
  caption: 'Portal',
  description: (title) => `${title}, semuanya di satu tempat`,
  groups: { work: 'Proses', people: 'Pengguna dan hak' },
  start: (label) => `${label}, mulai`,
  end: (label) => `${label}, sampai`,
  inUnit: (label, unit) => `${label} (${unit})`,
  or: ' atau ',
  look: (labels) => `Cari ${labels.join(' atau ')}`,
  done: (label) => `${label} berhasil.`,
  proxy: 'Tempat service menjawab (pintu masuknya). Hanya dibaca vite.config.ts.',
  base: 'Awalan semua alamat service. Kosong = alamat yang sama.',
};

export const PORTAL_WORDS = { en: EN, id: ID };

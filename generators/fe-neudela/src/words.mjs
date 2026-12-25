// words.mjs — what a generated spec says about the records of an app, in the languages an app can have (the
// texts of the app itself are in src/text of the template). `noun`, `plural` and `label` are as they are
// inside a sentence ("purchase order"), `Noun` starts one.

/** "a user", "a unit": in the app of a domain (speakOf). What is made of a TMF spec stays as it is, with "an usage". */
let bySound = false;
export const speakBySound = (yes) => { bySound = yes; };

/** "a policy", "an alarm type" */
export const an = (phrase) => `${/^[aeiou]/i.test(phrase) && !(bySound && /^(us[aeiou]|uni[^dmn]|eu|one\b)/i.test(phrase)) ? 'an' : 'a'} ${phrase}`;

const EN = {
  /** The page the app starts with, in the menu. */
  home: 'Overview',

  // ── list ──
  overview: 'Overview',
  canDo: ({ create, edit, remove }, plural) => {
    const more = [...(create ? ['create'] : []), ...(edit ? ['edit'] : []), ...(remove ? ['delete'] : [])];
    return more.length ? `${['Find', ...more.slice(0, -1)].join(', ')} and ${more.at(-1)} ${plural}.` : `Look up ${plural}.`;
  },
  searchBy: (plural, label) => `Search ${plural} by ${label}`,
  /** `more` = it looks in more than there is room to say. */
  searchIn: (labels, more) => `Search ${more ? `${labels.join(', ')}…` : labels.join(' or ')}`,
  searchLog: 'Search by record, person or reason',
  searchWho: (reason) => (reason ? 'Search by person or reason' : 'Search by person'),
  nameOf: (Label) => `${Label} name`,
  noneYet: (plural) => `No ${plural} yet`,
  createFirst: (button) => `Create the first one with “${button}”.`,
  appearHere: (Plural) => `${Plural} appear here as soon as there are any.`,
  newOne: (Title) => `New ${Title}`,
  view: 'View details',
  viewOf: (record) => `View ${record}`,
  edit: 'Edit',
  editOf: (record) => `Edit ${record}`,
  delete: 'Delete',
  deleteOf: (record) => `Delete ${record}`,
  deleteTitle: (noun) => `Delete ${noun}?`,
  deleteText: 'will be permanently removed. This action cannot be undone.',
  deleted: (Noun) => `${Noun} deleted`,

  // ── form ──
  create: (noun) => `Create ${noun}`,
  requiredMark: 'Fields marked * are required.',
  created: (Noun) => `${Noun} created successfully`,
  onlyChanges: 'Only the fields you change are saved.',
  save: 'Save changes',
  updated: (Noun) => `${Noun} updated successfully`,
  noChanges: 'No changes to save.',
  whatFor: (noun) => `What this ${noun} is for`,
  pick: (label) => `Select ${an(label)}`,
  pickOne: (label) => `Select ${an(label)}.`,
  pickDate: 'Select a date',
  pickTime: 'Select a time',
  enter: (label) => `Enter ${an(label)}.`,
  isRequired: (Label) => `${Label} is required`,
  example: (value) => `e.g. ${value}`,
  notBefore: (end, start) => `The ${end} can’t be before the ${start}.`,
  required: 'Required',
  optional: 'Optional',
  atLeastOne: 'At least one',
  fillOne: (noun) => `Fill in at least one ${noun}.`,
  none: (plural) => `No ${plural}.`,
  add: (noun) => `Add ${noun}`,
  remove: (noun) => `Remove ${noun} {n}`,
  /** One field of one entry of a list, read out. */
  ofEntry: (Noun, label) => `${Noun} {n} ${label}`,

  // ── record ──
  sections: 'Record sections',
  loading: (noun) => `Loading ${noun}…`,
  notFound: (Noun) => `${Noun} not found`,
  noSuch: (noun) => `There is no ${noun} at this address`,
  noSuchWhy: 'It may have been deleted, the link may be incomplete, or it is not one of those you can see.',
  summaryOf: (Noun) => `${Noun} summary`,
  recorded: 'Recorded',
  openTab: (Title) => `{0} — open the ${Title} tab`,
  search: (plural) => `Search ${plural}`,
  details: 'Details',
  dates: 'Dates',
  files: 'Pictures and files',
  open: (noun) => `Open the ${noun}`,

  // ── steps ──
  changed: 'Change saved.',
  copied: 'Copy created.',
  reason: 'Reason',
  start: 'Start',
  fill: 'Fill in',
  submit: 'Send',
  approve: 'Approve',
  revise: 'Ask for changes',
  publish: 'Publish',
  published: 'Published.',
  resetPassword: 'Create a temporary password',
  resetPasswordText: 'The old password stops working, and this person is signed out everywhere.',
  /** In the audit log: what was done. Other steps go by their label. */
  did: {
    create: 'Created', update: 'Changed', delete: 'Deleted', resetPassword: 'New password created', start: 'Started', submit: 'Sent', approve: 'Approved',
    revise: 'Sent back', attach: 'File added', detach: 'File removed', publish: 'Published', release: 'Taken from whoever could no longer do it', expire: 'Closed: its time is over',
  },

  // ── app ──
  portal: (title) => `${title} portal`,
  caption: 'Portal',
  /** The groups of the menu and of a form in a first layout (domainLayout.mjs). */
  layout: { forms: 'Forms', master: 'Master data', access: 'Access', log: 'Log', general: 'General' },
};

/** `['a', 'b', 'c']` → "a, b, dan c" */
const dan = (list) => (list.length > 2 ? `${list.slice(0, -1).join(', ')}, dan ${list.at(-1)}` : list.join(' dan '));

const ID = {
  home: 'Beranda',

  // ── list ──
  overview: 'Ringkasan',
  canDo: ({ create, edit, remove }, plural) => {
    const more = [...(create ? ['buat'] : []), ...(edit ? ['ubah'] : []), ...(remove ? ['hapus'] : [])];
    return more.length ? `${dan(['Cari', ...more])} ${plural}.` : `Cari dan lihat ${plural}.`;
  },
  searchBy: (plural, label) => `Cari ${plural} menurut ${label}`,
  searchIn: (labels, more) => `Cari ${more ? `${labels.join(', ')}…` : labels.join(' atau ')}`,
  searchLog: 'Cari nama data, orang, atau alasan',
  searchWho: (reason) => (reason ? 'Cari nama orang atau alasan' : 'Cari nama orang'),
  nameOf: (Label) => `Nama ${Label.charAt(0).toLowerCase()}${Label.slice(1)}`,
  noneYet: (plural) => `Belum ada ${plural}`,
  createFirst: (button) => `Mulai dengan “${button}”.`,
  appearHere: (Plural) => `${Plural} tampil di sini begitu ada.`,
  newOne: (Title) => `Buat ${Title.charAt(0).toLowerCase()}${Title.slice(1)}`,
  view: 'Lihat detail',
  viewOf: (record) => `Lihat ${record}`,
  edit: 'Ubah',
  editOf: (record) => `Ubah ${record}`,
  delete: 'Hapus',
  deleteOf: (record) => `Hapus ${record}`,
  deleteTitle: (noun) => `Hapus ${noun}?`,
  deleteText: 'akan dihapus dan tidak bisa dikembalikan.',
  deleted: (Noun) => `${Noun} dihapus`,

  // ── form ──
  create: (noun) => `Buat ${noun}`,
  requiredMark: 'Isian bertanda * wajib diisi.',
  created: (Noun) => `${Noun} berhasil dibuat`,
  onlyChanges: 'Hanya isian yang Anda ubah yang disimpan.',
  save: 'Simpan perubahan',
  updated: (Noun) => `${Noun} berhasil diperbarui`,
  noChanges: 'Tidak ada perubahan untuk disimpan.',
  whatFor: (noun) => `Kegunaan ${noun} ini`,
  pick: (label) => `Pilih ${label}`,
  pickOne: (label) => `Pilih ${label}.`,
  pickDate: 'Pilih tanggal',
  pickTime: 'Pilih jam',
  enter: (label) => `Isi ${label}.`,
  isRequired: (Label) => `${Label} wajib diisi`,
  example: (value) => `mis. ${value}`,
  notBefore: (end, start) => `${end.charAt(0).toUpperCase()}${end.slice(1)} tidak boleh sebelum ${start}.`,
  required: 'Wajib',
  optional: 'Opsional',
  atLeastOne: 'Minimal satu',
  fillOne: (noun) => `Isi minimal satu ${noun}.`,
  none: (plural) => `Belum ada ${plural}.`,
  add: (noun) => `Tambah ${noun}`,
  remove: (noun) => `Hapus ${noun} {n}`,
  ofEntry: (Noun, label) => `${label.charAt(0).toUpperCase()}${label.slice(1)}, ${Noun.charAt(0).toLowerCase()}${Noun.slice(1)} {n}`,

  // ── record ──
  sections: 'Bagian data',
  loading: (noun) => `Memuat ${noun}…`,
  notFound: (Noun) => `${Noun} tidak ditemukan`,
  noSuch: (noun) => `Tidak ada ${noun} di alamat ini`,
  noSuchWhy: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
  summaryOf: (Noun) => `Ringkasan ${Noun.charAt(0).toLowerCase()}${Noun.slice(1)}`,
  recorded: 'Ada',
  openTab: (Title) => `{0}, buka tab ${Title}`,
  search: (plural) => `Cari ${plural}`,
  details: 'Rincian',
  dates: 'Waktu',
  files: 'Foto dan file',
  open: (noun) => `Buka ${noun}`,

  // ── steps ──
  changed: 'Perubahan disimpan.',
  copied: 'Salinan dibuat.',
  reason: 'Alasan',
  start: 'Mulai',
  fill: 'Isi',
  submit: 'Kirim',
  approve: 'Setujui',
  revise: 'Minta revisi',
  publish: 'Publikasikan',
  published: 'Sudah dipublikasikan.',
  resetPassword: 'Buat kata sandi sementara',
  resetPasswordText: 'Kata sandi lama tidak berlaku lagi, dan orang ini keluar dari semua perangkat.',
  did: {
    create: 'Dibuat', update: 'Diubah', delete: 'Dihapus', resetPassword: 'Kata sandi dibuat ulang', start: 'Mulai dikerjakan', submit: 'Dikirim', approve: 'Disetujui',
    revise: 'Dikembalikan', attach: 'File ditambahkan', detach: 'File dihapus', publish: 'Dipublikasikan', release: 'Dilepas dari petugasnya', expire: 'Ditutup: lewat batas akhir',
  },

  // ── app ──
  portal: (title) => `Portal ${title}`,
  caption: 'Portal',
  layout: { forms: 'Form', master: 'Data master', access: 'Akses', log: 'Catatan', general: 'Umum' },
};

export const WORDS = { en: EN, id: ID };

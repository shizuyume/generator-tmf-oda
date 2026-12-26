import { pick } from '../text';

// The words of what only some services have on a record: steps, related records, files.

const EN = {
  /** Leaves the question before a step; "Cancel" could be the step itself. */
  back: 'Go back',
  done: 'Done',
  reasonNeeded: 'Say why.',

  /** The button that opens the screen made from a record: to do the work, to check it, or to look at it. */
  work: 'Fill in',
  check: 'Check',
  result: 'View the result',
  build: 'Build the form',
  permissions: 'Permissions',
  form: 'View the form',

  /** Something was refused because what is on screen is old. */
  changedMeanwhile: 'Somebody else changed this in the meantime. You now see how it is; check it and try again.',
  notNow: 'This can’t be done right now.',
  fresh: 'You now see how it is.',

  /** A new password, shown to whoever made it. */
  password: {
    title: 'Temporary password',
    body: (name: string) => `Give this to ${name} now. It is shown only once.`,
    until: (time: string) => `It works until ${time}, and has to be changed at the first sign-in.`,
    copy: 'Copy the password',
  },

  file: {
    add: 'Upload',
    change: 'Change',
    remove: 'Remove',
    removeTitle: (label: string) => `Remove this file (${label})?`,
    removeText: 'It can’t be brought back.',
    enlarge: (label: string) => `Show ${label} large`,
    open: (label: string) => `Open ${label}`,
    preparing: 'Preparing the picture…',
    sending: 'Sending…',
    saved: 'File saved.',
    removed: 'File removed.',
    none: 'No file yet',
    wrongType: (kinds: string) => `Choose a file of this kind: ${kinds}.`,
    tooLarge: (limit: string) => `This file is too large. At most ${limit} is accepted.`,
    unreadable: 'This picture can’t be read. Choose another one.',
  },

  /** The search box of a list, where it cannot search what it usually does. */
  searchBy: (records: string, label: string) => `Search ${records} by ${label.toLowerCase()}`,
  /** …and one that looks in several attributes; there is only room to say some of them. */
  searchIn: (records: string, labels: string[], all: number) => `Search ${(labels.length < all ? labels.join(', ') : labels.join(' or ')).toLowerCase() || records}${labels.length < all && labels.length ? '…' : ''}`,
};

const ID: typeof EN = {
  back: 'Kembali',
  done: 'Selesai',
  reasonNeeded: 'Tulis alasannya.',

  work: 'Kerjakan',
  check: 'Periksa',
  result: 'Lihat hasil',
  build: 'Susun form',
  permissions: 'Hak akses',
  form: 'Lihat form',

  changedMeanwhile: 'Data ini baru saja diubah orang lain. Yang tampil sekarang sudah yang terbaru; periksa, lalu coba lagi.',
  notNow: 'Ini belum bisa dilakukan sekarang.',
  fresh: 'Yang tampil sekarang sudah yang terbaru.',

  password: {
    title: 'Kata sandi sementara',
    body: (name) => `Berikan ke ${name} sekarang. Kata sandi ini hanya tampil sekali.`,
    until: (time) => `Berlaku sampai ${time}, dan harus diganti saat pertama kali masuk.`,
    copy: 'Salin kata sandi',
  },

  file: {
    add: 'Unggah',
    change: 'Ganti',
    remove: 'Hapus',
    removeTitle: (label) => `Hapus file ini (${label})?`,
    removeText: 'File yang dihapus tidak bisa dikembalikan.',
    enlarge: (label) => `Perbesar ${label}`,
    open: (label) => `Buka ${label}`,
    preparing: 'Menyiapkan gambar…',
    sending: 'Mengirim…',
    saved: 'File disimpan.',
    removed: 'File dihapus.',
    none: 'Belum ada file',
    wrongType: (kinds) => `Pilih file berjenis ${kinds}.`,
    tooLarge: (limit) => `File ini terlalu besar. Paling besar ${limit}.`,
    unreadable: 'Gambar ini tidak bisa dibaca. Pilih gambar lain.',
  },

  searchBy: (records, label) => `Cari ${records} menurut ${label.toLowerCase()}`,
  searchIn: (records, labels, all) => `Cari ${(labels.length < all ? labels.join(', ') : labels.join(' atau ')).toLowerCase() || records}${labels.length < all && labels.length ? '…' : ''}`,
};

export const WORDS = pick({ en: EN, id: ID });

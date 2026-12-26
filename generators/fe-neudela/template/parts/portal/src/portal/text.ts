import { pick } from '../text';

// What the portal itself says, in the words of whoever uses it: never an id, the name of a request or of an API.
// What records, steps and components are called comes from the application. The words about processes and tasks
// are in runs/words.ts.

export const WORDS = pick({
  en: {
    greeting: (hour: number, name?: string) => `${hour < 11 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${name ? `, ${name}` : ''}`,
    down: {
      one: (title: string) => `${title} can’t be reached right now. It is tried again by itself.`,
      several: (titles: string) => `${titles} can’t be reached right now. They are tried again by themselves.`,
      others: 'Everything else goes on working.',
      back: (title: string) => `${title} is back.`,
    },
    offline: 'You are offline. What you have filled in stays here.',
    search: {
      title: 'Search',
      label: 'Look for a name or a number',
      hint: (kinds: string) => `Looks for ${kinds}.`,
      short: 'Type at least two characters.',
      nothing: (query: string) => `Nothing found for “${query}”.`,
      nothingHint: 'Try a shorter word, or a part of the number.',
      all: (count: string) => `View all ${count}`,
      failed: (title: string) => `${title} can’t be searched right now.`,
      found: (count: number) => (count === 1 ? '1 kind of record has it.' : `${count} kinds of records have it.`),
    },
    menu: { title: 'Menu' },
    todo: { all: (count: string) => `View all (${count})`, open: 'Open', empty: 'Nothing to do here.' },
    home: { nothing: 'Nothing is waiting for you.' },
    figures: {
      before: (value: string) => `${value} before`,
      more: (percent: string) => `up ${percent}`,
      less: (percent: string) => `down ${percent}`,
      same: 'as before',
      since: { day: 'yesterday', week: 'last week', month: 'last month' } as Record<string, string>,
      last: (n: number) => `in the last ${n} days`,
      compared: (n: number) => `than in the ${n} days before`,
      of: (part: string, whole: string) => `${part} of ${whole}`,
      notSet: 'Not set',
      other: 'Other',
    },
    none: 'none',
  },
  id: {
    greeting: (hour: number, name?: string) => `${hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam'}${name ? `, ${name}` : ''}`,
    down: {
      one: (title: string) => `Bagian ${title} sedang tidak bisa dihubungi. Dicoba lagi sendiri.`,
      several: (titles: string) => `Bagian ${titles} sedang tidak bisa dihubungi. Dicoba lagi sendiri.`,
      others: 'Bagian lain tetap bisa dipakai.',
      back: (title: string) => `Bagian ${title} sudah bisa dipakai lagi.`,
    },
    offline: 'Anda sedang tidak tersambung. Yang sudah diisi tetap ada di sini.',
    search: {
      title: 'Cari',
      label: 'Cari nama atau nomor',
      hint: (kinds: string) => `Mencari di ${kinds}.`,
      short: 'Ketik paling sedikit dua huruf.',
      nothing: (query: string) => `Tidak ada yang cocok dengan “${query}”.`,
      nothingHint: 'Coba kata yang lebih pendek, atau sebagian nomornya.',
      all: (count: string) => `Lihat semua ${count}`,
      failed: (title: string) => `${title} tidak bisa dicari sekarang.`,
      found: (count: number) => `Ada di ${count} jenis data.`,
    },
    menu: { title: 'Menu' },
    todo: { all: (count: string) => `Lihat semua (${count})`, open: 'Buka', empty: 'Tidak ada yang perlu dikerjakan di sini.' },
    home: { nothing: 'Tidak ada yang menunggu Anda.' },
    figures: {
      before: (value: string) => `sebelumnya ${value}`,
      more: (percent: string) => `naik ${percent}`,
      less: (percent: string) => `turun ${percent}`,
      same: 'sama seperti sebelumnya',
      since: { day: 'kemarin', week: 'minggu lalu', month: 'bulan lalu' } as Record<string, string>,
      last: (n: number) => `${n} hari terakhir`,
      compared: (n: number) => `dari ${n} hari sebelumnya`,
      of: (part: string, whole: string) => `${part} dari ${whole}`,
      notSet: 'Belum diisi',
      other: 'Lainnya',
    },
    none: 'tidak ada',
  },
});
/** `a, b, and c` */
export const listed = (items: string[]) => new Intl.ListFormat(pick({ en: 'en', id: 'id' }), { type: 'conjunction' }).format(items);

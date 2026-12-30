import { LANG } from '../../app/env';
import { LOCALE, formatRelativeTime, formatTime } from '../../components/list-table/format';
import { pick } from '../../text';
import { RESOURCES } from '../components';
import { moneyText } from '../format';
import type { Shows, Task, Then } from './types';

// What the portal says about processes and tasks, in the words of whoever uses it. Names of steps, answers and
// records come from the flow and the application; the sentences around them are here, in both languages.

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const lower = (text: string) => (/^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
const DAY = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });

/** `hari ini 17.00`, `besok 09.00`, `kemarin 14.02`, `26 Des 14.02`. */
export function whenText(iso: string, now = new Date()): string {
  const day = new Date(iso);
  if (Number.isNaN(day.getTime())) return '';
  const days = Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  const named = (W.days as Record<string, string>)[String(days)];
  return `${named ?? DAY.format(day)} ${formatTime(day)}`;
}
/** `pukul 17.00` today, `26 Des 17.00` on another day. */
export function clockText(iso: string, now = new Date()): string {
  const day = new Date(iso);
  return day.toDateString() === now.toDateString() ? W.at(formatTime(day)) : whenText(iso, now);
}
/** `3 jam lagi`, `2 menit yang lalu`. */
export const fromNow = (iso: string) => formatRelativeTime(iso);

/**
 * What an action did, said of what it did it to: `Kirim surat` → `surat dikirim`. Titles that are not a
 * verb and its object stay as they are.
 */
export function passive(title: string): string {
  if (LANG !== 'id') return lower(title);
  const [verb, ...rest] = title.trim().split(/\s+/);
  const isVerb = /(kan|i)$/i.test(verb) || BASE.has(verb.toLowerCase());
  if (!isVerb || rest.length > 3) return `“${title}”`;
  return rest.length ? `${lower(rest.join(' '))} di${verb.toLowerCase()}` : `di${verb.toLowerCase()}`;
}
const BASE = new Set(['terima', 'tahan', 'lepas', 'pesan', 'kirim', 'buat', 'tutup', 'tolak', 'catat', 'cetak', 'bayar', 'periksa', 'ubah', 'hapus', 'simpan', 'isi', 'tambah', 'ambil', 'jual', 'beli', 'minta', 'beri', 'ganti', 'hitung', 'pindah', 'tunda', 'pasang', 'antar', 'cek']);

/** What follows, as one sentence: `kontrak diterima, lalu surat dikirim`. */
export function thenText(then: Then[]): string {
  const parts = then.flatMap((t): string[] => {
    switch (t.kind) {
      case 'do': return [passive(t.title)];
      case 'undo': return [t.manual ? W.then.manual(t.title) : passive(t.title)];
      case 'keep': return [W.then.keep(t.title)];
      case 'wait': return [W.then.wait(t.title)];
      case 'depends': return [W.then.depends(t.title)];
      case 'attention': return [W.then.attention(t.title)];
      case 'end': return t.as === 'stopped' ? [W.then.stops(t.title)] : [];
      default: return [];
    }
  });
  if (!parts.length) return W.then.nothing;
  return `${capital(parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')}${W.then.and}${parts.at(-1)}`)}.`;
}

/** What each answer leads to, with answers that lead to the same thing named together. */
export function consequences(task: Task): { heads: string[]; text: string }[] {
  const all = [
    ...task.outcomes.filter((o) => o.then).map((o) => ({ head: outcomeDone(o.title), text: thenText(o.then!) })),
    ...(task.overdue?.then ? [{ head: W.task.overdue, text: thenText(task.overdue.then) }] : []),
  ];
  const out: { heads: string[]; text: string }[] = [];
  for (const one of all) {
    const same = out.find((x) => x.text === one.text);
    if (same) same.heads.push(one.head);
    else out.push({ heads: [one.head], text: one.text });
  }
  return out;
}
/** An answer once it was given: `Setujui` → `Disetujui`. */
export const outcomeDone = (title: string) => (LANG === 'id' && !/\s/.test(title.trim()) ? capital(passive(title)) : title);

/** What a value reads as. */
export function valueText(s: Shows): string {
  const v = s.value;
  if (v === undefined || v === null) return '';
  switch (s.type) {
    case 'money': return moneyText(v.value, v.unit) ?? '';
    case 'quantity': return `${v.amount} ${v.units ?? ''}`.trim();
    case 'reference': case 'record': return v.name ?? '';
    case 'choice': return v.title ?? String(v.value ?? '');
    case 'boolean': return v ? W.yes : W.no;
    case 'date': case 'datetime': return whenText(String(v));
    case 'period': return [v.startDateTime, v.endDateTime].filter(Boolean).map((x: string) => whenText(x)).join(' – ');
    case 'list': return (v as Shows[][]).map((row) => row.map(valueText).filter(Boolean).join(' · ')).join('; ');
    default: return String(v);
  }
}
/** The first amount of money a task shows: `senilai Rp 12.500.000`. */
const amountOf = (task: Task) => { const money = task.show.find((s) => s.type === 'money' && s.value); return money ? valueText(money) : null; };
/** What a record is called: `kontrak K-12`; and what kind of record it is. */
export const nounOf = (about: Task['about']) => (about?.resource ? RESOURCES[about.resource]?.noun : undefined);
export const aboutText = (about: Task['about']) => (about ? [nounOf(about), about.name].filter(Boolean).join(' ') : '');

export const W = pick({
  en: {
    days: { '-1': 'yesterday', '0': 'today', '1': 'tomorrow' },
    at: (time: string) => `at ${time}`,
    or: ' or ',
    yes: 'Yes',
    no: 'No',
    then: {
      and: ', then ',
      manual: (what: string) => `somebody has to ${lower(what)}`,
      keep: (what: string) => `“${what}” is not taken back`,
      wait: (what: string) => `it waits for “${what}”`,
      depends: (what: string) => `what follows depends on “${what}”`,
      attention: (what: string) => `“${what}” needs somebody`,
      stops: (what: string) => `it ends: ${lower(what)}`,
      nothing: 'Nothing else happens.',
    },
    task: {
      title: 'My tasks',
      away: 'I’m away…',
      waiting: (n: number) => `Waiting for you (${n})`,
      work: (n: number) => `Your work (${n})`,
      latest: 'Decided lately',
      empty: 'Nothing is waiting for your decision.',
      failed: 'The tasks can’t be loaded. They are tried again by themselves.',
      more: (n: number) => `Show ${n} more`,
      back: 'My tasks',
      pick: 'Choose a task on the left.',
      due: (when: string, left: string) => `Due ${when}, ${left}`,
      dueShort: (when: string) => capital(when),
      late: (when: string) => `Overdue since ${when}`,
      noDue: 'No deadline',
      submitted: (who: string, when: string) => `Asked by ${who}, ${when}`,
      submittedAt: (when: string) => `Asked ${when}`,
      overdue: 'Overdue',
      insteadOf: (who: string) => `You stand in for ${who}.`,
      own: (what: string) => `You asked for this ${what} yourself, so somebody else decides.`,
      changed: (what: string, at: string) => `This ${what} was changed ${at}, after the decision was asked for. Open the ${what} before you decide.`,
      open: (what: string) => `Open the ${what}`,
      of: (flow: string, number: number) => `${flow}, process ${number}`,
      done: 'Done',
      ask: (outcome: string, what: string, amount: string | null) => `${outcome} ${what}${amount ? ` worth ${amount}` : ''}?`,
      note: 'Note',
      noteOptional: 'Note (optional)',
      noteNeeded: 'Say why.',
      send: (outcome: string) => outcome,
      cancel: 'Back',
      sent: (outcome: string, what: string) => `${outcome}: ${what}.`,
      offline: 'Not sent yet. Your answer is still here. Press again once you are connected.',
      decided: (outcome: string, who: string, when: string) => `Already ${lower(outcome)} by ${who} ${when}. Your answer was not sent.`,
      decidedMine: (outcome: string, when: string) => `You decided: ${outcome}, ${when}.`,
      decidedBy: (outcome: string, who: string, when: string) => `${outcome} by ${who}, ${when}`,
      closed: {
        overdue: (at: string) => `The deadline passed ${at}, so this task is closed.`,
        stop: (what: string) => `No decision is needed any more: ${lower(what)}.`,
        cancelled: 'No decision is needed any more: the process was stopped.',
        undone: 'No decision is needed any more: the process was called off.',
      },
      notYours: 'This task is not for you.',
      ownWork: 'You asked for this yourself, so somebody else decides.',
      changedSince: 'This task has just changed. Look at it again before you answer.',
      gone: 'This task is not there. The link may not be complete.',
    },
    away: {
      title: 'I’m away',
      body: 'While you are away, somebody else can decide your tasks.',
      who: 'Who stands in for you',
      search: 'Type at least two letters of a name',
      none: 'Nobody of that name.',
      from: 'From',
      until: 'Until',
      reason: 'Reason (optional)',
      save: 'Save',
      close: 'Close',
      current: (who: string, from: string, until: string) => `${who} stands in for you, ${from} – ${until}.`,
      forOther: (who: string, until: string) => `You stand in for ${who} until ${until}.`,
      drop: 'Remove',
      saved: (who: string) => `${who} stands in for you.`,
      dropped: 'Nobody stands in for you any more.',
      wrong: { own: 'You can’t stand in for yourself.', 'too-early': 'The last day has to be after the first, and not in the past.', 'too-long': 'At most 60 days.', required: 'Fill this in.' },
    },
    count: (n: number) => (n === 1 ? '1 task is waiting' : `${n} tasks are waiting`),
  },
  id: {
    days: { '-1': 'kemarin', '0': 'hari ini', '1': 'besok' },
    at: (time: string) => `pukul ${time}`,
    or: ' atau ',
    yes: 'Ya',
    no: 'Tidak',
    then: {
      and: ', lalu ',
      manual: (what: string) => `seseorang harus ${lower(what)}`,
      keep: (what: string) => `“${what}” tidak dikembalikan`,
      wait: (what: string) => `menunggu “${what}”`,
      depends: (what: string) => `selanjutnya tergantung “${what}”`,
      attention: (what: string) => `“${what}” perlu ditangani`,
      stops: (what: string) => `berakhir: ${lower(what)}`,
      nothing: 'Tidak ada yang terjadi lagi.',
    },
    task: {
      title: 'Tugas saya',
      away: 'Saya berhalangan…',
      waiting: (n: number) => `Menunggu Anda (${n})`,
      work: (n: number) => `Pekerjaan Anda (${n})`,
      latest: 'Terakhir diputuskan',
      empty: 'Tidak ada yang menunggu keputusan Anda.',
      failed: 'Tugas tidak bisa dimuat. Dicoba lagi sendiri.',
      more: (n: number) => `Tampilkan ${n} lagi`,
      back: 'Tugas saya',
      pick: 'Pilih tugas di sebelah kiri.',
      due: (when: string, left: string) => `Paling lambat ${when}, ${left}`,
      dueShort: (when: string) => capital(when),
      late: (when: string) => `Lewat batas sejak ${when}`,
      noDue: 'Tanpa batas waktu',
      submitted: (who: string, when: string) => `Diajukan ${who}, ${when}`,
      submittedAt: (when: string) => `Diajukan ${when}`,
      overdue: 'Lewat batas',
      insteadOf: (who: string) => `Anda menggantikan ${who}.`,
      own: (what: string) => `Anda yang mengajukan ${what} ini, jadi orang lain yang memutuskan.`,
      changed: (what: string, at: string) => `${capital(what)} ini diubah ${at}, sesudah persetujuan diminta. Buka ${what}nya dulu sebelum memutuskan.`,
      open: (what: string) => `Buka ${what}`,
      of: (flow: string, number: number) => `${flow}, proses ${number}`,
      done: 'Sudah dikerjakan',
      ask: (outcome: string, what: string, amount: string | null) => `${outcome} ${what}${amount ? ` senilai ${amount}` : ''}?`,
      note: 'Catatan',
      noteOptional: 'Catatan (boleh kosong)',
      noteNeeded: 'Tulis alasannya.',
      send: (outcome: string) => outcome,
      cancel: 'Kembali',
      sent: (outcome: string, what: string) => `${outcome}: ${what}.`,
      offline: 'Belum terkirim. Jawaban Anda masih di sini. Tekan lagi setelah tersambung.',
      decided: (outcome: string, who: string, when: string) => `Sudah ${lower(outcome)} ${who} ${when}. Jawaban Anda tidak dikirim.`,
      decidedMine: (outcome: string, when: string) => `Anda sudah memutuskan: ${outcome}, ${when}.`,
      decidedBy: (outcome: string, who: string, when: string) => `${outcome} ${who}, ${when}`,
      closed: {
        overdue: (at: string) => `Batas waktunya lewat ${at}, jadi tugas ini sudah ditutup.`,
        stop: (what: string) => `Tidak perlu diputuskan lagi: ${what}.`,
        cancelled: 'Tidak perlu diputuskan lagi: prosesnya dihentikan.',
        undone: 'Tidak perlu diputuskan lagi: prosesnya dibatalkan.',
      },
      notYours: 'Tugas ini bukan untuk Anda.',
      ownWork: 'Anda yang mengajukannya, jadi orang lain yang memutuskan.',
      changedSince: 'Tugas ini baru saja berubah. Periksa lagi sebelum menjawab.',
      gone: 'Tidak ada tugas di alamat ini. Tautannya mungkin tidak lengkap.',
    },
    away: {
      title: 'Saya berhalangan',
      body: 'Selama Anda berhalangan, tugas Anda bisa diputuskan pengganti.',
      who: 'Pengganti',
      search: 'Ketik paling sedikit dua huruf nama',
      none: 'Tidak ada yang bernama itu.',
      from: 'Mulai',
      until: 'Sampai',
      reason: 'Alasan (boleh kosong)',
      save: 'Simpan',
      close: 'Tutup',
      current: (who: string, from: string, until: string) => `${who} menggantikan Anda, ${from} – ${until}.`,
      forOther: (who: string, until: string) => `Anda menggantikan ${who} sampai ${until}.`,
      drop: 'Hapus',
      saved: (who: string) => `${who} menggantikan Anda.`,
      dropped: 'Tidak ada lagi yang menggantikan Anda.',
      wrong: { own: 'Anda tidak bisa menggantikan diri sendiri.', 'too-early': 'Tanggal terakhir harus sesudah tanggal mulai, dan belum lewat.', 'too-long': 'Paling lama 60 hari.', required: 'Wajib diisi.' },
    },
    count: (n: number) => `${n} tugas menunggu`,
  },
});

/** The question before an answer is sent, with what it leads to. */
export function askText(task: Task, outcome: { title: string; then?: Then[] }): { title: string; body: string } {
  const what = aboutText(task.about) || task.title;
  return { title: W.task.ask(outcome.title, what, amountOf(task)), body: outcome.then ? thenText(outcome.then) : '' };
}

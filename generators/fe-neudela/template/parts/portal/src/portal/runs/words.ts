import { LANG } from '../../app/env';
import { LOCALE, formatRelativeTime, formatTime } from '../../components/list-table/format';
import { pick } from '../../text';
import { RESOURCES } from '../components';
import { moneyText } from '../format';
import { CODES } from './codes';
import type { LogLine, RunLine, RunStep, Shows, Status, Task, Then, Waits, Who } from './types';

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
    spans: { m: ['minute', 'minutes'], h: ['hour', 'hours'], d: ['day', 'days'], w: ['week', 'weeks'] } as Record<string, [string, string]>,
    run: {
      title: 'All processes',
      chips: { active: 'Active', attention: 'Needs attention', running: 'Running', waiting: 'Waiting', ended: 'Ended', all: 'All' },
      chipsLabel: 'Which processes',
      search: 'Look for a number or a name…',
      columns: { process: 'Process', now: 'Now', status: 'Status', flow: 'Flow', started: 'Began' },
      noun: ['process', 'processes'] as [string, string],
      empty: 'No processes yet.',
      emptyBody: (example: string | null) => (example ? `Processes begin by themselves, for example when ${lower(example)}.` : 'Processes begin by themselves, or when somebody starts one.'),
      emptyFiltered: 'No process fits.',
      denied: 'You are not allowed to look at processes.',
      gone: 'There is no process at this address. The link may not be complete.',
      back: 'All processes',
      version: (flow: string, n: number) => `${flow}, version ${n}`,
      began: (when: string) => `began ${when}`,
      since: (when: string) => `since ${when}`,
      until: (when: string) => `until ${when}`,
      tabs: { steps: 'Steps', picture: 'Picture of the flow', log: 'History' },
      tabsLabel: 'About this process',
      nothingYet: 'Just begun: no step is done yet.',
      stuckAt: (step: string) => `Stopped at “${step}”`,
      working: (step: string) => `Working on “${step}”`,
      takingBack: (step: string) => `Taking back “${step}”`,
      waitsFor: (who: string) => `Waiting for ${who}`,
      waitsUntil: (when: string) => `Waiting until ${when}`,
      waitsFlow: (flow: string) => `Waiting for another flow: ${flow}`,
      by: (when: string) => `, by ${when}`,
      held: 'Held until the flow goes on.',
      doneAt: (when: string) => `Completed ${when}`,
      stoppedAs: (title: string) => `Stopped: ${lower(title)}`,
      undoneAt: (when: string, why: string | null) => `Called off ${when}${why ? `: ${lower(why)}` : ''}`,
      cancelledBy: (who: string | null, when: string) => `Stopped ${who ? `by ${who} ` : ''}${when}`,
      tries: (n: number, last: string | null) => `${n} tries${last ? `, last ${last}` : ''}`,
      otherwise: 'Otherwise',
      rows: (title: string, done: number, total: number) => `${title}: ${done} of ${total}`,
      decided: (outcome: string, who: string | null) => `${outcome}${who ? `, ${who}` : ''}`,
      instead: (who: string) => `for ${who}`,
      refused: (why: string) => `Refused: ${lower(why)}`,
      skipped: (who: string | null, why: string | null) => `Skipped${who ? ` by ${who}` : ''}${why ? `: ${why}` : ''}`,
      undone: (when: string | null) => `Taken back${when ? ` ${when}` : ''}`,
      notDone: 'Not done after all',
      given: 'Given',
      gave: 'Gave',
      because: 'Why',
      holds: 'yes',
      holdsNot: 'no',
      note: 'Note',
      reason: 'Reason',
      left: 'Not taken back',
      endedBy: (who: string, why: string | null) => `Stopped by ${who}${why ? `: ${why}` : ''}.`,
      folded: (n: number) => `Show ${n} more steps`,
      rowOf: (n: number) => `Line ${n}`,
      child: (number: number) => `process ${number}`,
      started: { event: (what: string) => `Begun by “${what}”`, manual: (who: string) => `Begun by ${who}`, flow: (what: string) => `Begun by the flow “${what}”`, schedule: 'Begun on schedule' },
      failed: 'The processes can’t be loaded.',
      retry: 'Try again',
      later: 'It is tried again by itself.',
      noPicture: 'The picture can’t be drawn here.',
      pickStep: 'Choose a step in the picture to read about it.',
      ops: { is: 'is', isNot: 'is not', in: 'is one of', notIn: 'is none of', contains: 'contains', atLeast: 'at least', atMost: 'at most', moreThan: 'more than', lessThan: 'less than', between: 'between', before: 'before', after: 'after', on: 'on', filled: 'filled in' } as Record<string, string>,
    },
    act: {
      retry: 'Retry now',
      skip: 'Skip…',
      cancel: 'Call the process off…',
      handOver: 'Hand over…',
      notDone: 'It did not happen: retry',
      happened: 'It happened: go on…',
      back: 'Back',
      reason: 'Reason',
      retryTitle: (step: string) => `Retry “${step}”?`,
      retrySafe: (component: string) => `The step is sent to ${component} again. It is safe: it will not happen twice.`,
      retryAgain: 'The step is done again.',
      notDoneBody: (component: string) => `You looked in ${component} and it did not happen. The step is sent again, as a new one.`,
      skipTitle: (step: string) => `Skip “${step}”?`,
      skipNext: (step: string, next: string) => `“${step}” counts as done, then it goes on to “${next}”.`,
      skipEnd: (step: string) => `“${step}” counts as done, then the process ends.`,
      skipBack: (step: string) => `“${step}” counts as taken back by you, and taking back goes on.`,
      happenedBody: (step: string) => `You looked and “${step}” happened. It counts as done.`,
      chooseWay: 'Which way does it go?',
      chooseOutput: (what: string) => `Choose the ${lower(what)} you made yourself.`,
      cancelTitle: 'Call the process off?',
      cancelEnds: 'The process stops.',
      cancelBack: (what: string) => `Taken back: ${what}.`,
      cancelKeep: (what: string) => `Not taken back: ${what}.`,
      cancelManual: (what: string) => `Somebody has to: ${what}.`,
      cancelUndo: 'Take back what was done',
      cancelPlain: 'Only stop it, take nothing back',
      handTitle: (step: string) => `Hand over “${step}”`,
      handBody: 'The task goes to one person, who can decide it.',
      handWho: 'To whom',
      retried: 'The step is tried again.',
      skipped: 'The step is skipped.',
      cancelled: 'The process is stopped.',
      handedOver: (who: string) => `The task went to ${who}.`,
      search: 'Type at least two letters',
      none: 'Nothing of that name.',
      open: (n: number) => `Open process ${n}`,
    },
    start: {
      button: 'Start a process…',
      title: 'Start a process',
      body: 'A process does the steps of its flow one after the other.',
      flow: 'Flow',
      for: (what: string) => `For which ${lower(what)}`,
      missed: 'For a record whose process did not begin by itself.',
      go: 'Start',
      none: 'You can’t start any flow.',
      started: (n: number) => `Process ${n} began.`,
    },
    record: {
      tab: 'Processes',
      of: (number: number, flow: string) => `Process ${number}, ${flow}`,
      more: (n: number) => (n === 1 ? '1 other process' : `${n} other processes`),
      open: 'Open the process',
      began: (when: string) => `began ${when}`,
      empty: (noun: string) => `No process for this ${noun} yet.`,
      failed: (noun: string) => `Processes can’t be shown right now. The ${noun} can be used all the same.`,
      notBegun: (noun: string) => `Its process has not begun. This ${noun} is saved, so it need not be made again.`,
      begin: 'Start its process',
      changing: (noun: string, flow: string) => `This ${noun} is in a process (${flow}). What you change may change its next steps.`,
    },
    home: {
      tasks: 'Waiting for your decision',
      attention: 'Needs attention',
      all: (n: string) => `View all (${n})`,
      look: 'Look',
      handle: 'Handle',
    },
    engine: {
      down: (title: string, since: string, n: number) => `${title} has not answered since ${since}. ${n === 1 ? '1 process waits' : `${n} processes wait`}.`,
      failed: (n: number) => (n === 1 ? '1 event could not be worked with.' : `${n} events could not be worked with.`),
      show: 'Look at them',
      hide: 'Hide',
      tries: (n: number) => `tried ${n} times`,
      retry: 'Work with it again',
      drop: 'Throw away…',
      dropTitle: (what: string) => `Throw away “${what}”?`,
      dropBody: 'It is not worked with any more. Say why, for whoever looks later.',
      retried: 'The event is worked with again.',
      dropped: 'The event is thrown away.',
      label: 'Events that could not be worked with',
    },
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
    spans: { m: ['menit', 'menit'], h: ['jam', 'jam'], d: ['hari', 'hari'], w: ['minggu', 'minggu'] } as Record<string, [string, string]>,
    run: {
      title: 'Semua proses',
      chips: { active: 'Aktif', attention: 'Perlu ditangani', running: 'Berjalan', waiting: 'Menunggu', ended: 'Sudah berakhir', all: 'Semua' },
      chipsLabel: 'Proses mana',
      search: 'Cari nomor atau nama…',
      columns: { process: 'Proses', now: 'Sekarang', status: 'Status', flow: 'Alur', started: 'Mulai' },
      noun: ['proses', 'proses'] as [string, string],
      empty: 'Belum ada proses.',
      emptyBody: (example: string | null) => (example ? `Proses dimulai sendiri, misalnya saat ${lower(example)}.` : 'Proses dimulai sendiri, atau saat seseorang memulainya.'),
      emptyFiltered: 'Tidak ada proses yang cocok.',
      denied: 'Anda tidak punya izin untuk melihat proses.',
      gone: 'Tidak ada proses di alamat ini. Tautannya mungkin tidak lengkap.',
      back: 'Semua proses',
      version: (flow: string, n: number) => `${flow}, versi ${n}`,
      began: (when: string) => `mulai ${when}`,
      since: (when: string) => `sejak ${when}`,
      until: (when: string) => `s.d. ${when}`,
      tabs: { steps: 'Langkah', picture: 'Gambar alur', log: 'Riwayat' },
      tabsLabel: 'Tentang proses ini',
      nothingYet: 'Baru dimulai, belum ada langkah yang selesai.',
      stuckAt: (step: string) => `Berhenti di “${step}”`,
      working: (step: string) => `Sedang mengerjakan “${step}”`,
      takingBack: (step: string) => `Sedang mengembalikan “${step}”`,
      waitsFor: (who: string) => `Menunggu ${who}`,
      waitsUntil: (when: string) => `Menunggu sampai ${when}`,
      waitsFlow: (flow: string) => `Menunggu alur lain: ${flow}`,
      by: (when: string) => `, paling lambat ${when}`,
      held: 'Ditahan sampai alurnya dilanjutkan.',
      doneAt: (when: string) => `Selesai ${when}`,
      stoppedAs: (title: string) => `Berhenti: ${lower(title)}`,
      undoneAt: (when: string, why: string | null) => `Dibatalkan ${when}${why ? `: ${lower(why)}` : ''}`,
      cancelledBy: (who: string | null, when: string) => `Dihentikan ${who ? `${who} ` : ''}${when}`,
      tries: (n: number, last: string | null) => `${n} percobaan${last ? `, terakhir ${last}` : ''}`,
      otherwise: 'Lainnya',
      rows: (title: string, done: number, total: number) => `${title}: ${done} dari ${total}`,
      decided: (outcome: string, who: string | null) => `${outcome}${who ? `, ${who}` : ''}`,
      instead: (who: string) => `untuk ${who}`,
      refused: (why: string) => `Ditolak: ${lower(why)}`,
      skipped: (who: string | null, why: string | null) => `Dilewati${who ? ` ${who}` : ''}${why ? `: ${why}` : ''}`,
      undone: (when: string | null) => `Dikembalikan${when ? ` ${when}` : ''}`,
      notDone: 'Tidak jadi dikerjakan',
      given: 'Diberikan',
      gave: 'Hasilnya',
      because: 'Sebabnya',
      holds: 'ya',
      holdsNot: 'tidak',
      note: 'Catatan',
      reason: 'Alasan',
      left: 'Tidak dikembalikan',
      endedBy: (who: string, why: string | null) => `Dihentikan ${who}${why ? `: ${why}` : ''}.`,
      folded: (n: number) => `Tampilkan ${n} langkah lain`,
      rowOf: (n: number) => `Baris ${n}`,
      child: (number: number) => `proses ${number}`,
      started: { event: (what: string) => `Dimulai oleh “${what}”`, manual: (who: string) => `Dimulai ${who}`, flow: (what: string) => `Dimulai alur “${what}”`, schedule: 'Dimulai sesuai jadwal' },
      failed: 'Proses tidak bisa dimuat.',
      retry: 'Coba lagi',
      later: 'Dicoba lagi sendiri.',
      noPicture: 'Gambarnya tidak bisa ditampilkan di sini.',
      pickStep: 'Pilih langkah di gambar untuk membaca rinciannya.',
      ops: { is: 'adalah', isNot: 'bukan', in: 'salah satu dari', notIn: 'bukan salah satu dari', contains: 'memuat', atLeast: 'paling sedikit', atMost: 'paling banyak', moreThan: 'lebih dari', lessThan: 'kurang dari', between: 'di antara', before: 'sebelum', after: 'sesudah', on: 'pada', filled: 'terisi' } as Record<string, string>,
    },
    act: {
      retry: 'Ulangi sekarang',
      skip: 'Lewati…',
      cancel: 'Batalkan proses…',
      handOver: 'Alihkan…',
      notDone: 'Belum terjadi, ulangi',
      happened: 'Sudah terjadi, lanjutkan…',
      back: 'Kembali',
      reason: 'Alasan',
      retryTitle: (step: string) => `Ulangi “${step}”?`,
      retrySafe: (component: string) => `Langkah ini dikirim lagi ke bagian ${component}. Aman diulang: langkahnya tidak akan terjadi dua kali.`,
      retryAgain: 'Langkah ini dijalankan lagi.',
      notDoneBody: (component: string) => `Anda sudah memeriksa di bagian ${component} dan langkahnya belum terjadi. Langkah ini dikirim lagi sebagai kiriman baru.`,
      skipTitle: (step: string) => `Lewati “${step}”?`,
      skipNext: (step: string, next: string) => `“${step}” dianggap selesai, lalu lanjut ke “${next}”.`,
      skipEnd: (step: string) => `“${step}” dianggap selesai, lalu prosesnya berakhir.`,
      skipBack: (step: string) => `“${step}” dianggap sudah Anda kembalikan sendiri, lalu pembatalannya berlanjut.`,
      happenedBody: (step: string) => `Anda sudah memeriksa dan “${step}” sudah terjadi. Langkahnya dianggap selesai.`,
      chooseWay: 'Lewat cabang mana?',
      chooseOutput: (what: string) => `Pilih ${lower(what)} yang Anda buat sendiri.`,
      cancelTitle: 'Batalkan proses?',
      cancelEnds: 'Proses berhenti.',
      cancelBack: (what: string) => `Yang dikembalikan: ${what}.`,
      cancelKeep: (what: string) => `Yang tidak bisa dikembalikan: ${what}.`,
      cancelManual: (what: string) => `Yang harus dikerjakan orang: ${what}.`,
      cancelUndo: 'Kembalikan yang sudah dikerjakan',
      cancelPlain: 'Hentikan saja, tanpa mengembalikan apa pun',
      handTitle: (step: string) => `Alihkan “${step}”`,
      handBody: 'Tugas ini diberikan kepada satu orang, yang bisa memutuskannya.',
      handWho: 'Kepada',
      retried: 'Langkahnya diulang.',
      skipped: 'Langkahnya dilewati.',
      cancelled: 'Prosesnya dihentikan.',
      handedOver: (who: string) => `Tugasnya dialihkan ke ${who}.`,
      search: 'Ketik paling sedikit dua huruf',
      none: 'Tidak ada yang cocok.',
      open: (n: number) => `Buka proses ${n}`,
    },
    start: {
      button: 'Mulai proses…',
      title: 'Mulai proses',
      body: 'Proses mengerjakan langkah alurnya satu per satu.',
      flow: 'Alur',
      for: (what: string) => `Untuk ${lower(what)} yang mana`,
      missed: 'Untuk data yang prosesnya tidak dimulai sendiri.',
      go: 'Mulai',
      none: 'Belum ada alur yang boleh Anda mulai.',
      started: (n: number) => `Proses ${n} dimulai.`,
    },

    record: {
      tab: 'Proses',
      of: (number: number, flow: string) => `Proses ${number}, ${flow}`,
      more: (n: number) => `${n} proses lain`,
      open: 'Lihat proses',
      began: (when: string) => `mulai ${when}`,
      empty: (noun: string) => `Belum ada proses untuk ${noun} ini.`,
      failed: (noun: string) => `Proses tidak bisa ditampilkan sekarang. Data ${noun} tetap bisa dipakai.`,
      notBegun: (noun: string) => `Prosesnya belum dimulai. ${capital(noun)} ini sudah tersimpan, jadi tidak perlu dibuat lagi.`,
      begin: 'Mulai prosesnya',
      changing: (noun: string, flow: string) => `${capital(noun)} ini sedang diproses (${flow}). Perubahan Anda bisa memengaruhi langkah berikutnya.`,
    },
    home: {
      tasks: 'Menunggu keputusan Anda',
      attention: 'Perlu ditangani',
      all: (n: string) => `Lihat semua (${n})`,
      look: 'Periksa',
      handle: 'Tangani',
    },
    engine: {
      down: (title: string, since: string, n: number) => `Bagian ${title} tidak menjawab sejak ${since}. ${n} proses menunggu.`,
      failed: (n: number) => `${n} kejadian tidak bisa diproses.`,
      show: 'Lihat',
      hide: 'Tutup',
      tries: (n: number) => `${n} kali dicoba`,
      retry: 'Proses lagi',
      drop: 'Buang…',
      dropTitle: (what: string) => `Buang “${what}”?`,
      dropBody: 'Kejadian ini tidak diproses lagi. Tulis alasannya untuk yang memeriksa kemudian.',
      retried: 'Kejadiannya diproses lagi.',
      dropped: 'Kejadiannya dibuang.',
      label: 'Kejadian yang tidak bisa diproses',
    },
  },
});

/** The question before an answer is sent, with what it leads to. */
export function askText(task: Task, outcome: { title: string; then?: Then[] }): { title: string; body: string } {
  const what = aboutText(task.about) || task.title;
  return { title: W.task.ask(outcome.title, what, amountOf(task)), body: outcome.then ? thenText(outcome.then) : '' };
}

// ── processes ──

const C = pick({ en: CODES.en, id: CODES.id });
export { C as CODE };

/** `{name}` in a sentence filled in; what is not there is left out. */
export const fill = (text: string, params: Record<string, unknown> = {}) => text.replace(/\{(\w+)\}/g, (_, key: string) => (params[key] === undefined || params[key] === null ? '' : String(params[key])));

/** `1h` → `1 jam`. */
export function spanText(text: unknown): string {
  const [, n, unit] = /^(\d+)([mhdw])$/.exec(String(text ?? '')) ?? [];
  if (!n) return String(text ?? '');
  const [one, many] = W.spans[unit];
  return `${n} ${Number(n) === 1 ? one : many}`;
}
export const listWords = (items: string[]) => new Intl.ListFormat(LOCALE, { type: 'disjunction' }).format(items);
/** Who is waited for: `Kepala bagian atau Sari`. */
export const whoText = (who: Who[] = []) => listWords(who.map((w) => ('role' in w ? w.role.title : w.person.name ?? '')).filter(Boolean));

/** The status of a process as a word; `completed` that ended as stopped is `Berhenti`. */
export const statusWord = (line: { status: Status; ended?: { as?: string } | null }) => (line.status === 'completed' && line.ended?.as === 'stopped' ? C.status.stopped : C.status[line.status] ?? line.status);
export const stateWord = (state: string) => C.state[state] ?? state;

/** What a process waits for: a person, a moment, an event or another flow. */
export function waitsText(waits: Waits | undefined, title: string): string {
  const R = W.run;
  const due = waits?.due ? R.by(whenText(waits.due)) : '';
  switch (waits?.kind) {
    case 'person': return `${R.waitsFor(lower(title))}${due}`;
    case 'time': return waits.due ? R.waitsUntil(whenText(waits.due)) : R.waitsFor(lower(title));
    case 'flow': return R.waitsFlow(waits.title ?? title);
    case 'event': return `${R.waitsFor(lower(waits.title ?? title))}${due}`;
    default: return R.waitsFor(lower(title));
  }
}

/** A process in a few words: where it is, or how it ended. */
export function runSentence(run: RunLine): string {
  const R = W.run;
  const at = (iso?: string | null) => (iso ? whenText(iso) : '');
  const stuck = run.now.find((n) => n.state === 'stuck');
  switch (run.status) {
    case 'held': return R.held;
    case 'attention': return R.stuckAt(stuck?.title ?? run.now[0]?.title ?? '');
    case 'running': return R.working(run.now.find((n) => n.state === 'working' || n.state === 'ready')?.title ?? run.now[0]?.title ?? '');
    case 'undoing': { const n = run.now.find((x) => x.state === 'working') ?? run.now.find((x) => x.state === 'ready') ?? run.now[0]; return n ? R.takingBack(n.title) : C.status.undoing; }
    case 'waiting': { const n = run.now.find((x) => x.waits) ?? run.now[0]; return n ? waitsText(n.waits, n.title) : C.status.waiting; }
    case 'completed': return run.ended?.as === 'stopped' && run.ended.title ? R.stoppedAs(run.ended.title) : R.doneAt(at(run.endedAt));
    case 'undone': return R.undoneAt(at(run.endedAt), run.ended?.title ?? null);
    case 'cancelled': return R.cancelledBy((run.ended as { by?: { name?: string | null } | null } | null | undefined)?.by?.name ?? null, at(run.endedAt));
    default: return statusWord(run);
  }
}

/** A comparison of a condition, as somebody reads it: `Jumlah Rp 12.000.000 paling sedikit Rp 10.000.000`. */
export function becauseText(b: { title: string; type: string; value?: any; is: string; than?: any; holds: boolean }): string {
  const value = valueText({ title: b.title, type: b.type, value: b.value });
  const than = b.than === undefined || b.than === null ? '' : typeof b.than === 'object' ? valueText({ title: '', type: b.type === 'money' || ('unit' in b.than) ? 'money' : b.type, value: b.than }) : b.type === 'money' ? moneyText(b.than) ?? String(b.than) : String(b.than);
  return `${b.title} ${value} ${W.run.ops[b.is] ?? b.is} ${than}`.replace(/\s+/g, ' ').trim();
}

/** A step in a few words, as the history, the timeline and the picture say it. */
export function stepSentence(step: RunStep): string | undefined {
  const R = W.run;
  const at = (iso?: string | null) => (iso ? whenText(iso) : null);
  if (step.undo?.state === 'working') return C.undo.working;
  if (step.undo?.state === 'failed') return C.undo.failed;
  switch (step.state) {
    case 'done': {
      if (step.rows) return R.rows(step.title, step.rows.done, step.rows.total);
      if (step.decided) return R.decided(step.decided.title, step.decided.by?.name ?? null);
      if (step.chose) {
        const title = step.chose.title ?? R.otherwise;
        const why = step.chose.because?.find((b) => b.holds === (step.chose!.branch !== null)) ?? step.chose.because?.[0];
        return why ? `${title}: ${lower(why.title)} ${valueText({ title: '', type: why.type, value: why.value })}`.trim() : title;
      }
      const given = step.input?.find((x) => x.type === 'list') ?? step.input?.[0];
      const first = given?.type === 'list' ? (given.value as Shows[][])[0] : null;
      if (first?.length) return [first.find((c) => c.type === 'number' || c.type === 'integer'), first.find((c) => c.type === 'reference')].filter(Boolean).map((c) => valueText(c!)).join(' ');
      return R.doneAt(at(step.endedAt) ?? '');
    }
    case 'ready': case 'working': return (step.attempts ?? 0) > 1 ? R.tries(step.attempts!, at(step.lastAt)) : stateWord('working');
    case 'waiting': return step.rows ? R.rows(step.title, step.rows.done, step.rows.total) : step.type === 'undo' && !step.waits ? C.undo.working : waitsText(step.waits, step.title); // it waits for what it takes back
    case 'stuck': return step.attempts && step.attempts > 1 ? R.tries(step.attempts, at(step.lastAt)) : stateWord('stuck');
    case 'refused': return step.refused ? R.refused(step.refused.title) : stateWord('refused');
    case 'skipped': return R.skipped(step.skipped?.by?.name ?? null, step.skipped?.reason ?? null);
    case 'undone': return R.undone(at(step.undo?.at));
    case 'stopped': return R.notDone;
    default: return undefined;
  }
}

/** Why a process waits for somebody, and what can be done: `params` as the engine gives them. */
export function causeText(code: string, params: Record<string, any> = {}, attempts?: number): { cause: string; todo: string } {
  const filled = { ...params, for: params.for ? (LANG === 'id' ? ` selama ${spanText(params.for)}` : ` for ${spanText(params.for)}`) : '', attempts: attempts ?? params.attempts ?? '', message: params.message ? `: ${params.message}` : '' };
  const todo = code === 'no-answer' && params.unsure ? C.todo.unsure : C.todo[code] ?? '';
  return { cause: fill(C.cause[code] ?? code, filled), todo: fill(todo, filled) };
}

/** A line of the history. */
export function logText(line: LogLine): string {
  const p = line.params ?? {};
  const who = line.who?.name ? fill(CODES[LANG === 'id' ? 'id' : 'en'].by, { name: line.who.name }) : '';
  const asWord = p.as ? (p.as === 'completed' ? C.status.completed : p.as === 'stopped' ? C.status.stopped : C.status[p.as] ?? p.as) : '';
  return fill(C.log[line.code] ?? line.code, {
    title: line.title ?? p.title ?? '', who, branch: p.branch ?? W.run.otherwise, outcome: p.outcome ?? '', event: p.event ? (line.code === 'started' ? ` (${p.event})` : lower(p.event)) : '',
    text: p.text ? `: ${p.text}` : '', to: p.to ? ` ${p.to}` : '', attempt: p.attempt ?? '', code: p.code ? C.short[p.code] ?? p.code : '',
    as: [asWord, p.title].filter(Boolean).join(', '), instead: p.insteadOf ? fill(CODES[LANG === 'id' ? 'id' : 'en'].instead, { name: p.insteadOf }) : '',
  });
}

/** A refused request, in a sentence; `params` of its first error fill it in. */
export function problemText(err: unknown): string | null {
  const e = err as { problem?: string; problems?: { params?: Record<string, unknown> }[]; detail?: string } | null;
  if (!e?.problem || !CODES.id.problem[e.problem]) return null;
  const params = e.problems?.[0]?.params ?? {};
  return fill(C.problem[e.problem], { ...params, component: (params.component as string | undefined) ?? '' });
}

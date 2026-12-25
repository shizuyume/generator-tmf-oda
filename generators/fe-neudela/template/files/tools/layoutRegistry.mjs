// What spec/layout.yaml can arrange, in tables: the blocks of a page, how a field of a form can look,
// what it accepts, and the style of the app. The schema (layoutSchema.mjs) and the checker
// (checkLayout.mjs) are made from them, so a new block is an entry in BLOCKS plus its component in src/.
//
// A property:  schema  what YAML may hold (JSON Schema)
//              names   the value is a name from this list of the app (`many`: several, each once)
//              keys    an object whose keys are names from this list
//              each    a list of objects with these `props`
//              props   an object with these properties
//              about   the hint an editor shows
import { DENSITIES, FONTS, NEUTRALS, PRESETS, RADII, SHADOWS, TONES } from './theme.mjs';

const text = { schema: { type: 'string', minLength: 1 } };
const flag = { schema: { type: 'boolean' } };
const oneOf = (...values) => ({ schema: { enum: values } });
const upTo = (maximum) => ({ schema: { type: 'integer', minimum: 1, maximum } });
const name = (names) => ({ names });
const names = (list) => ({ names: list, many: true });
const about = (hint, property) => ({ ...property, about: hint });

const value = { type: ['string', 'number', 'boolean'] };
const values = { oneOf: [value, { type: 'array', minItems: 1, items: value }] };

// ── pages ──

/** Widths of a page (not of the window), smallest first: src/layout/layout.css says from how many pixels. */
export const SIZES = ['base', 'md', 'lg'];
export const PAGE_SIZES = [5, 10, 25, 50];

/** `showWhen`: exactly one test on another field (in a form) or on an attribute (on a record page). */
export const CONDITION = {
  required: ['field'],
  props: {
    field: name('subjects'),
    equals: about('Nilainya ini, atau salah satu dari daftar ini.', { schema: values }),
    not: about('Nilainya bukan ini, atau bukan salah satu dari daftar ini.', { schema: values }),
    filled: about('true = terisi, false = kosong.', flag),
  },
};
export const TESTS = ['equals', 'not', 'filled'];

/** The blocks, and where each can be: on a record page, on the Overview (`home`), or on both. */
export const BLOCKS = {
  stats: {
    on: ['record'],
    about: 'Angka ringkas record dalam satu baris. Tanpa items: semuanya.',
    props: { items: names('stats') },
  },
  'key-value': {
    on: ['record'],
    about: 'Atribut record beserta labelnya.',
    required: ['title', 'items'],
    props: {
      title: text,
      items: names('details'),
      display: about('rows = label di kiri, nilai di kanan. grid = nilai di bawah label, beberapa per baris. Bawaan: mengikuti lebar kolom.', oneOf('rows', 'grid')),
    },
  },
  'entity-rows': {
    on: ['record'],
    about: 'Beberapa entri pertama sebuah koleksi, dengan tautan ke semuanya.',
    required: ['source'],
    props: { source: name('collections'), limit: about('Jumlah entri; bawaan 5.', upTo(20)) },
  },
  collection: {
    on: ['record'],
    about: 'Seluruh koleksi, dengan pencarian dan pilihan tabel atau kartu. Koleksinya tidak lagi punya tab sendiri, kecuali disebut di tabs.',
    required: ['source'],
    props: { source: name('collections') },
  },
  timeline: { on: ['record'], about: 'Tanggal-tanggal penting record.', props: {} },
  metric: {
    on: ['home'],
    about: 'Jumlah record sebuah halaman. Diklik: membuka halamannya.',
    required: ['page'],
    props: {
      page: name('pages'),
      title: text,
      where: about('Hanya record dengan nilai ini, misalnya { lifecycleStatus: Active }.', { keys: 'attributes', schema: values }),
      note: text,
    },
  },
  breakdown: {
    on: ['home'],
    about: 'Jumlah record per nilai sebuah atribut, sebagai batang.',
    required: ['page', 'by'],
    props: {
      page: name('pages'),
      by: name('attributes'),
      title: text,
      values: about('Nilai yang ditampilkan beserta urutannya, termasuk yang jumlahnya nol. Bawaan: semua nilai yang ada.', { schema: { type: 'array', minItems: 1, uniqueItems: true, items: value } }),
    },
  },
  recent: {
    on: ['home'],
    about: 'Record terbaru.',
    required: ['page'],
    props: {
      page: name('pages'),
      by: about('Tanggal yang menentukan mana yang terbaru. Bawaan: lastUpdate, bila record punya.', name('dates')),
      title: text,
      limit: about('Jumlah record; bawaan 5.', upTo(20)),
    },
  },
  work: {
    on: ['home'],
    about: 'Tugas pengguna yang sedang masuk: yang perlu diperbaiki, terlambat, hari ini, dan berikutnya; juga yang menunggu pemeriksaannya dan yang belum ada petugasnya. page = halaman yang record-nya diisi sebagai form.',
    required: ['page'],
    props: { page: { names: 'pages' } },
  },
  links: {
    on: ['home'],
    about: 'Jalan pintas ke halaman, form baru, atau alamat lain.',
    required: ['items'],
    props: {
      title: text,
      items: {
        each: {
          props: {
            page: name('pages'),
            create: about('true = langsung membuka form baru.', flag),
            url: { schema: { type: 'string', pattern: '^https?://' } },
            label: text,
            note: text,
          },
        },
      },
    },
  },
  text: {
    on: ['record', 'home'],
    about: 'Teks biasa; baris kosong memulai paragraf baru.',
    required: ['text'],
    props: { title: text, text },
  },
  custom: {
    on: ['record', 'home'],
    about: 'Komponen React milik Anda: src/custom/<component>.tsx.',
    required: ['component'],
    props: { component: name('custom'), title: text, props: about('Diteruskan ke komponennya.', { schema: { type: 'object' } }) },
  },
};

// ── style ──

const oneOfThese = (options) => oneOf(...Object.keys(options));
const corners = about('Sudut dalam 4, 8, 12, atau 16 px; full = bulat penuh.', oneOf(...Object.keys(RADII), 'full'));
const tone = about('Warna latarnya: surface = seperti kartu, tint = sedikit warna utama, brand = warna utama, dark = gelap, juga di mode terang.', oneOfThese(TONES));
// one value: no end of the declaration, no other rule, nothing to load
const tokens = { keys: 'tokens', schema: { type: 'string', minLength: 1, pattern: '^(?!.*(url\\(|/\\*))[^;{}<>\\\\]+$' } };

/** `theme`: the look of the whole app. theme.mjs turns it into CSS. */
export const THEME = {
  props: {
    preset: about('Tampilan siap pakai. Pilihan lain di sini menimpa isinya.', oneOfThese(PRESETS)),
    primary: about('Warna utama, misalnya "#2563eb". Turunannya dibuat sendiri, dan teksnya selalu terbaca di mode terang dan gelap.', { schema: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } }),
    neutral: about('Nada abu-abu: slate = bawaan neudela (agak biru), gray = tanpa warna, warm = hangat, brand = sedikit warna utama.', oneOfThese(NEUTRALS)),
    radius: about('Sudut semua komponen: 0, 4, 8 (bawaan), 12, atau 16 px.', oneOfThese(RADII)),
    density: about('Jarak antar isi dan tinggi komponen.', oneOfThese(DENSITIES)),
    font: about('Inter (disajikan app), font lain dari Google Fonts (izinkan di CSP, lihat deploy/README.md), system = font perangkat, atau font sendiri: name dan stylesheet (alamat, atau file di public/).', {
      schema: {
        oneOf: [
          { enum: FONTS },
          { type: 'object', additionalProperties: false, required: ['name', 'stylesheet'], properties: { name: { type: 'string', pattern: '^[A-Za-z0-9 -]+$' }, stylesheet: { type: 'string', pattern: '^(https://|/)[^\\s"<>]+$' } } },
        ],
      },
    }),
    components: about('Satu jenis komponen saja.', {
      props: {
        button: { props: { radius: corners } },
        field: { props: { radius: corners } },
        card: { props: { radius: about('Sudut kartu.', oneOfThese(RADII)), shadow: oneOfThese(SHADOWS), border: about('false = tanpa garis tepi.', flag) } },
        badge: { props: { radius: corners } },
        table: { props: { striped: about('true = baris berselang-seling.', flag), lines: about('Garis antar baris, antar baris dan kolom, atau tanpa garis.', oneOf('rows', 'grid', 'none')) } },
        topbar: { props: { tone } },
        sidebar: { props: { tone } },
      },
    }),
    tokens: about('Token neudela tertentu, bila pilihan di atas tidak cukup. light juga berlaku di mode gelap untuk token yang tidak punya nilai gelap.', { props: { light: tokens, dark: tokens } }),
  },
};

// ── fields of a form ──

/** `form.controls.<field>`: how the field looks, what it says and what it starts with. */
export const SETTINGS = {
  control: about('Bentuk isian; pilihannya tergantung jenis field.', oneOf('input', 'textarea', 'dropdown', 'radio', 'radio-cards', 'segmented', 'checkbox', 'yes-no', 'date-picker', 'picker', 'rating', 'entries', 'checkboxes', 'multi-select')),
  label: text,
  hint: about('Penjelasan singkat di dekat field.', text),
  placeholder: text,
  default: about('Nilai awal saat membuat record atau menambah entri. Tanggal: 2026-01-31 atau today; jam: 06:00 atau now; tanggal dan jam: 2026-01-31T06:00, todayT17:00, nextT17:00 (besok bila hari ini sudah lewat), atau now. Objek: nilai per field.', { schema: { oneOf: [value, { type: 'object', minProperties: 1, additionalProperties: value }] } }),
  options: about('Pilihan yang boleh diisi. Field pilihan dari API: menyaring, mengurutkan, atau memberi label.', {
    schema: {
      type: 'array',
      minItems: 1,
      items: {
        oneOf: [
          { type: 'string', minLength: 1 },
          { type: 'object', additionalProperties: false, required: ['value'], properties: { value: { type: 'string', minLength: 1 }, label: text.schema, hint: text.schema } },
        ],
      },
    },
  }),
  optionsFrom: about('Teks di dalam list: pilihannya diambil dari entri list lain di form ini. value = atribut yang disimpan, label = atribut yang ditampilkan.', {
    schema: { type: 'object', additionalProperties: false, required: ['list', 'value'], properties: { list: text.schema, value: text.schema, label: text.schema } },
  }),
  rows: about('Tinggi textarea dalam baris.', upTo(30)),
  collapsed: about('Objek: tertutup sampai dibuka.', flag),
};

const limit = about('Angka; untuk tanggal: 2026-01-31 atau today; untuk jam: 06:00 atau now; untuk tanggal dan jam: salah satunya, 2026-01-31T06:00, atau todayT17:00; untuk list: jumlah entri.', { schema: { oneOf: [{ type: 'number' }, { type: 'string', pattern: '^(now|(today|\\d{4}-\\d{2}-\\d{2})(T\\d{2}:\\d{2})?|\\d{2}:\\d{2})$' }] } });
const characters = { schema: { type: 'integer', minimum: 1 } };

/** `form.rules.<field>`: what the field accepts. */
export const RULES = {
  required: about('true, atau teks pesannya. Field yang sudah wajib menurut API tetap wajib.', { schema: { oneOf: [{ const: true }, text.schema] } }),
  minLength: characters,
  maxLength: characters,
  min: limit,
  max: limit,
  pattern: about('Ekspresi reguler; message menjelaskan bentuk yang diminta.', text),
  message: text,
  unique: about('Nilai yang sudah dipakai record lain: ditanyakan saat menyimpan, atau ditolak.', oneOf('warning', 'error')),
  notBefore: about('Tanggal atau angka: tidak boleh sebelum (di bawah) field ini. Tanggal dan jam bisa dibandingkan dengan tanggal. false = tanpa aturan bawaan.', { schema: { oneOf: [{ type: 'string' }, { const: false }] } }),
  order: about('Objek: field di dalamnya dari yang paling awal. false = tanpa aturan bawaan.', { schema: { oneOf: [{ type: 'array', minItems: 2, uniqueItems: true, items: { type: 'string' } }, { const: false }] } }),
  uniqueBy: about('List: yang membedakan entri satu dari yang lain. false = tanpa aturan bawaan.', { schema: { oneOf: [{ type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string' } }, { const: false }] } }),
};

/** The controls to choose one value from a list. */
export const CHOICES = ['dropdown', 'radio', 'radio-cards', 'segmented'];
const WORDS = ['label', 'hint', 'placeholder'];

/** By the kind of a field: its controls (the first is what it gets by itself), and which settings and rules mean something for it. */
export const FIELDS = {
  text: { controls: ['input', 'textarea'], settings: [...WORDS, 'default', 'options', 'optionsFrom', 'rows'], rules: ['required', 'minLength', 'maxLength', 'pattern', 'message', 'unique'] },
  url: { controls: ['input'], settings: [...WORDS, 'default'], rules: ['required', 'minLength', 'maxLength', 'unique'] },
  textarea: { controls: ['textarea', 'input'], settings: [...WORDS, 'default', 'rows'], rules: ['required', 'minLength', 'maxLength', 'pattern', 'message'] },
  number: { controls: ['input', 'rating'], settings: [...WORDS, 'default'], rules: ['required', 'min', 'max', 'notBefore'] },
  date: { controls: ['date-picker'], settings: [...WORDS, 'default'], rules: ['required', 'min', 'max', 'notBefore'] },
  datetime: { controls: ['date-picker'], settings: [...WORDS, 'default'], rules: ['required', 'min', 'max', 'notBefore'] },
  time: { controls: ['input'], settings: [...WORDS, 'default'], rules: ['required', 'min', 'max', 'notBefore'] },
  enum: { controls: CHOICES, settings: [...WORDS, 'default', 'options'], rules: ['required'] },
  json: { controls: ['textarea'], settings: WORDS, rules: ['required'] },
  boolean: { controls: ['checkbox', 'yes-no'], settings: ['label', 'hint', 'default'], rules: [] },
  ref: { controls: ['picker'], settings: WORDS, rules: ['required'] },
  group: { controls: [], settings: ['label', 'hint', 'default', 'collapsed'], rules: ['required', 'order'] },
  list: { controls: ['entries', 'checkboxes', 'multi-select'], settings: ['label', 'hint'], rules: ['required', 'min', 'max', 'uniqueBy'] },
};

/** What a field is once its control is chosen: a text with options is a choice, and takes the rules of one. */
export function kindWith(kind, { control, options, optionsFrom } = {}) {
  if (kind === 'text' && (options || optionsFrom)) return 'enum';
  if (kind === 'text' && control === 'textarea') return 'textarea';
  if (kind === 'textarea' && control === 'input') return 'text';
  return control === 'yes-no' ? 'enum' : kind;
}

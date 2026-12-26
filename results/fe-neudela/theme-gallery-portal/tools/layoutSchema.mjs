// The JSON Schema of spec/layout.yaml, made from layoutRegistry.mjs.
//
//   layoutSchema()        any app: what the checker validates with; it looks the names up itself
//   layoutSchema(names)   one app (spec/layout.names.json): the pages, columns and fields it has, so
//                         that an editor completes them (spec/layout.schema.json)
import { BLOCKS, CHOICES, CONDITION, FIELDS, PAGE_SIZES, RULES, SETTINGS, SIZES, THEME, kindWith } from './layoutRegistry.mjs';

const string = { type: 'string' };
const about = (description, schema) => ({ description, ...schema });
const object = (properties, required = [], more = {}) => ({ type: 'object', additionalProperties: false, ...(required.length ? { required } : {}), properties, ...more });
const list = (items, more = {}) => ({ type: 'array', minItems: 1, ...more, items });
const mapValues = (o, change) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, change(v, k)]));

/** One name of the app: any text, or one of the names it has (a list, or where that is defined). */
const named = (known) => (known?.$ref ? known : known?.length ? { enum: known } : string);
const eachOnce = (known) => list(named(known), { uniqueItems: true });

const nothing = () => undefined;
/** What is used in several places is written once, under $defs. */
const reference = (name) => ({ $ref: `#/$defs/${name}` });
/** A property of the registry; `known(names)` = the names of that list, undefined when they are not known. */
function property(p, known = nothing) {
  let { schema } = p;
  if (p.names) schema = p.many ? eachOnce(known(p.names)) : named(known(p.names));
  else if (p.keys) schema = { type: 'object', minProperties: 1, propertyNames: named(known(p.keys)), additionalProperties: p.schema };
  else if (p.each) schema = list(shape(p.each, known));
  else if (p.props) schema = { ...shape(p, known), minProperties: 1 };
  return p.about ? about(p.about, schema) : schema;
}
function shape({ props, required }, known, first = {}) {
  return object({ ...first, ...mapValues(props, (p) => property(p, known)) }, required);
}
const some = (properties, keys) => object(Object.fromEntries(keys.map((k) => [k, property(properties[k])])), [], { minProperties: 1 });

// ── fields ──

/** A pattern says nothing to the user without its message. */
const withMessage = (schema) => ({ ...schema, dependentRequired: { pattern: ['message'], message: ['pattern'] } });

/** What a field can have: `settings` and `rules`, of any field and by its kind. */
const FIELD_DEFS = Object.fromEntries([
  ['settings', some(SETTINGS, Object.keys(SETTINGS))],
  ['rules', withMessage(some(RULES, Object.keys(RULES)))],
  ...Object.entries(FIELDS).flatMap(([kind, { controls, settings }]) => {
    const looks = settings.includes('options') ? [...new Set([...controls, ...CHOICES])] : controls;
    const own = some(SETTINGS, settings);
    const control = { ...property(SETTINGS.control), enum: looks };
    // a field takes the rules of whatever its control makes of it
    const rules = [...new Set([kind, ...looks.map((c) => kindWith(kind, { control: c }))].flatMap((k) => FIELDS[k].rules))];
    return [
      [`settings.${kind}`, looks.length > 1 ? { ...own, properties: { control, ...own.properties } } : own],
      [`rules.${kind}`, withMessage(some(RULES, rules))],
    ];
  }),
]);
const perField = (which, inputs) => (inputs
  ? object(mapValues(inputs, (kind) => reference(`${which}.${kind}`)))
  : { type: 'object', additionalProperties: reference(which) });

// ── rows, columns and blocks ──

const COLUMNS = { type: 'integer', minimum: 1, maximum: 12 };
const SPAN = about('Lebar dari 12 kolom: satu angka, atau per lebar halaman. Ukuran yang tidak disebut mengikuti ukuran di bawahnya.', {
  oneOf: [COLUMNS, object(Object.fromEntries(SIZES.map((s) => [s, COLUMNS])), [], { minProperties: 1 })],
});
const span = reference('span');
const key = { type: 'string', pattern: '^[a-z][A-Za-z0-9-]*$' };

/** Rows of columns, each with a list of `items` under `what`. */
const rows = (what, items) => list(list(object({
  span,
  sticky: about('Tetap terlihat saat halaman digulir.', { type: 'boolean' }),
  [what]: list(items),
}, [what])));

/** One of the blocks a page can have; `extra` = properties every one of them takes. */
const blockOn = (page, known, extra = {}) => ({
  type: 'object',
  required: ['block'],
  discriminator: { propertyName: 'block' },
  oneOf: Object.entries(BLOCKS).filter(([, b]) => b.on.includes(page)).map(([name, b]) => {
    const own = shape(b, known, { block: { const: name } });
    return about(b.about, { ...own, required: ['block', ...(b.required ?? [])], properties: { ...own.properties, ...extra } });
  }),
});

const mode = about('auto = dialog sebesar isinya, atau halaman sendiri bila isiannya banyak. dialog tanpa size = dialog dengan lebar tetap.', { enum: ['auto', 'dialog', 'page'], default: 'auto' });
const size = about('Lebar dialog: 520, 760, atau 1040 px. auto = mengikuti isinya, dan membesar bila isinya bertambah.', { enum: ['auto', 'sm', 'md', 'lg'], default: 'auto' });
const navigation = { enum: ['scroll', 'tabs', 'steps'], default: 'scroll' };
const unplaced = { enum: ['append', 'error'], default: 'append' };
const afterCreate = about('Yang tampil setelah record dibuat: record itu, atau daftarnya.', { enum: ['record', 'list'], default: 'record' });
const template = { enum: ['main-aside', 'aside-main', 'stacked'], default: 'main-aside' };
const result = about('Hasil pekerjaan yang diisi, di layar lebar. main-aside = jawaban di kiri, keterangan dan keputusan di kanan; aside-main = sebaliknya; stacked = satu kolom.', object({ template }));

// ── pages ──

/** A resource page, `<page>` in $defs; `own` = its names, `app` = those of the whole app. */
function definePage(page, own, app) {
  const fields = own?.fields && Object.keys(own.fields);
  const collections = own && Object.keys(own.collections);
  const known = (names) => (names === 'collections' ? collections : own?.[names] ?? app?.[names]);
  const [fieldShown, blockShown, section, block] = ['fieldShown', 'blockShown', 'section', 'block'].map((part) => `${page}.${part}`);
  const area = { type: 'array', items: reference(block) };
  const look = (columns) => object({
    view: about('Tampilan awal; pengguna tetap bisa menggantinya.', { enum: ['table', 'cards'] }),
    columns: about('Kolom tabel beserta urutannya.', eachOnce(columns)),
  }, [], { minProperties: 1 });
  return {
    [fieldShown]: about('Tampil hanya bila syarat ini terpenuhi. Yang tersembunyi tidak diperiksa dan tidak dikirim.', shape(CONDITION, () => fields)),
    [blockShown]: about('Tampil hanya bila record memenuhi syarat ini.', shape(CONDITION, () => own && [...new Set([...own.attributes, ...own.details])])),
    [section]: object({
      key,
      title: string,
      description: string,
      collapsed: { type: 'boolean', default: false },
      showWhen: reference(fieldShown),
      fields: list(about('Nama field saja = lebar penuh.', { oneOf: [named(fields), object({ field: named(fields), span, showWhen: reference(fieldShown) }, ['field'])] })),
    }, ['key', 'title', 'fields']),
    [block]: blockOn('record', known, { showWhen: reference(blockShown) }),
    [page]: object({
      statusField: about('Atribut yang tampil sebagai badge status di list dan header detail.', named(own?.attributes)),
      list: object({
        columns: about('Urutan sekaligus pilihan kolom.', eachOnce(own?.columns)),
        filters: about('Urutan sekaligus pilihan filter.', eachOnce(own?.filters)),
        view: about('cards = kartu, board = papan dengan satu kolom per status (perlu statusField), feed = baris besar bertumpuk; semuanya juga di layar lebar.', { enum: ['table', 'cards', 'board', 'feed'], default: 'table' }),
        pageSize: about('Jumlah baris per halaman saat dibuka.', { enum: PAGE_SIZES, default: 10 }),
        sort: about('Urutan saat dibuka: nama kolom, atau -nama untuk yang terbesar atau terbaru dulu.', named(own?.sorts.flatMap((s) => [s, `-${s}`]))),
      }),
      form: object({
        mode,
        size,
        navigation,
        unplaced,
        afterCreate,
        hidden: about('Field yang sengaja tidak ditampilkan. Field wajib tidak boleh di sini.', eachOnce(fields)),
        sections: about('Section dari atas ke bawah.', list(reference(section))),
        rows: about('Pengganti sections: section di dalam baris dan kolom. Hanya untuk navigation scroll.', rows('sections', reference(section))),
        controls: about('Bentuk, teks, dan nilai awal per field: `name`, `price.value`, `taxItems.taxRate`.', perField('settings', own?.inputs)),
        rules: about('Aturan isian per field. Jenis field menentukan aturan mana yang berlaku.', perField('rules', own?.inputs)),
      }),
      detail: object({
        rows: about('Pengganti template dan areas: blok di dalam baris dan kolom.', rows('blocks', reference(block))),
        template,
        areas: object({ top: area, main: area, aside: area }),
        tabs: list(object({ key, label: string, show: about('Satu atau beberapa koleksi yang ditumpuk di tab ini.', eachOnce(collections)) }, ['key', 'label', 'show'])),
        collections: about('Tampilan tiap koleksi.', own ? object(mapValues(own.collections, look)) : { type: 'object', additionalProperties: look() }),
        related: about('Halaman lain yang record-nya merujuk record ini, masing-masing sebagai tab. by = referensinya, bila ada lebih dari satu; columns = kolom dari list halaman itu; first = tab paling depan, dan yang terbuka lebih dulu.',
          list(object({ page: named(own && Object.keys(own.related ?? {})), by: string, label: string, columns: eachOnce(), first: { type: 'boolean' } }, ['page']))),
      }),
      ...(!own || own.fill ? { result } : {}),
    }),
  };
}

const home = (app) => object({
  look: about('Kepala halaman: plain (bawaan), banner = pita berwarna utama, center = di tengah.', { enum: ['plain', 'banner', 'center'], default: 'plain' }),
  title: string,
  description: string,
  rows: about('Baris dari atas ke bawah; tiap baris berisi kolom dari kiri ke kanan.', rows('blocks', blockOn('home', (names) => app?.[names]))),
}, ['rows']);

export function layoutSchema(names) {
  const app = names && { pages: Object.keys(names.pages), custom: names.custom };
  const pages = names ? Object.entries(names.pages) : [];
  /** What a layout arranges; each of `themes` can have its own. */
  const arrangement = {
    shell: object({
      navigation: about('Letak menu: left, right, top, rail = jalur sempit berisi ikon, dock = bilah di bawah layar.', { enum: ['left', 'right', 'top', 'rail', 'dock'], default: 'left' }),
      width: about('full = selebar layar, centered = isi di tengah, paling lebar 1160 px.', { enum: ['full', 'centered'], default: 'full' }),
      menu: about('Kelompok menu. Halaman yang tidak disebut ditambahkan di akhir.', {
        type: 'array',
        items: object({ group: string, pages: eachOnce(names && Object.keys(names.menu)) }, ['pages']),
      }),
      hidden: about('Halaman tanpa menu, misalnya karena sudah menjadi tab di halaman lain. Alamatnya tetap berlaku.', eachOnce(names && Object.keys(names.menu))),
      aboutApi: about('false = tanpa halaman /about-api dan tautannya di menu. Tanpa pages.home, isinya tampil di Overview.', { type: 'boolean', default: true }),
      account: about('Nama pengguna dan tautan keluar di kanan atas. signOut = alamat keluar milik gateway SSO, mis. /oauth2/sign_out.', object({
        signOut: { type: 'string', pattern: '^(/|https?://)' },
      }, ['signOut'])),
    }),
    defaults: about('Berlaku untuk semua halaman resource, kecuali ditimpa di pages.', object({
      form: object({ mode, size, navigation, unplaced, afterCreate }),
      detail: object({ template }),
      result,
    })),
    pages: {
      type: 'object',
      properties: { home: about('Halaman Overview. Tanpa ini: ringkasan API.', reference('home')), ...Object.fromEntries(pages.map(([page]) => [page, reference(page)])) },
      additionalProperties: names ? false : reference('page'),
    },
  };
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'neudela-layout/v1',
    description: 'Susunan tampilan app neudela. Hanya merujuk nama field, kolom, dan tab dari spec neudela-fe/v1; tidak mendefinisikan data. Dibangkitkan dari tools/layoutRegistry.mjs.',
    ...object({
      apiVersion: { const: 'neudela-layout/v1' },
      kind: { const: 'FrontendLayout' },
      theme: about('Warna, sudut, kepadatan, font, dan gaya komponen. Tanpa ini: tampilan neudela.', { ...shape(THEME, () => names && reference('token')), minProperties: 1 }),
      themes: about('Beberapa tema untuk dipilih pengguna di bilah atas; yang pertama dipakai lebih dulu. Isinya seperti theme, ditambah name, dan bila perlu shell, defaults, dan pages yang menimpa susunan di bawah. Pakai theme atau themes, tidak keduanya.', {
        ...list({ ...shape(THEME, () => names && reference('token'), { name: about('Nama di daftar pilihan.', { type: 'string', minLength: 1, maxLength: 40 }), ...arrangement }), required: ['name'] }),
        minItems: 2,
      }),
      ...arrangement,
    }, ['apiVersion', 'kind']),
    $defs: {
      home: home(app),
      ...(names ? { token: { enum: names.tokens } } : {}),
      ...(names ? Object.assign({}, ...pages.map(([page, own]) => definePage(page, own, app))) : definePage('page')),
      span: SPAN,
      ...FIELD_DEFS,
    },
  };
}

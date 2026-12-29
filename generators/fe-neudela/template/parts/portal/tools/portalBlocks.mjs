// The blocks of the Overview that only a portal has, or that count another way there: the service adds the numbers
// up over all its records (GET /<collection>/stats), however many there are. layoutRegistry.mjs says what the parts
// of a property mean; src/portal/blocks.tsx draws them.
const text = { schema: { type: 'string', minLength: 1 } };
const flag = { schema: { type: 'boolean' } };
const oneOf = (...values) => ({ schema: { enum: values } });
const upTo = (maximum) => ({ schema: { type: 'integer', minimum: 1, maximum } });
const name = (names) => ({ names });
const about = (hint, property) => ({ ...property, about: hint });
const value = { type: ['string', 'number', 'boolean'] };
const values = { oneOf: [value, { type: 'array', minItems: 1, items: value }] };

const page = name('pages');
const where = about('Hanya record dengan nilai ini, misalnya { state: held } atau { state: [new, sent] }.', { keys: 'attributes', schema: values });
const sum = about('Jumlahkan atribut angka ini, bukan menghitung record. Perlu title.', name('amounts'));

export const PORTAL_BLOCKS = {
  tasks: {
    on: ['home'],
    about: 'Yang menunggu keputusan pengguna yang sedang masuk, yang paling dekat batas waktunya lebih dulu.',
    props: { title: text, limit: about('Banyaknya baris; bawaan 3.', upTo(10)) },
  },
  attention: {
    on: ['home'],
    about: 'Proses yang berhenti dan perlu ditangani, bagi yang berhak menanganinya.',
    props: { title: text, limit: about('Banyaknya baris; bawaan 3.', upTo(10)) },
  },
  todo: {
    on: ['home'],
    about: 'Record yang perlu dikerjakan, misalnya yang ditahan atau yang hampir jatuh tempo. Kosong = bloknya hilang.',
    required: ['page', 'where'],
    props: {
      page,
      where,
      title: text,
      due: about('Tanggal batasnya. Yang paling dekat lebih dulu, dan yang sudah lewat ditandai.', name('dates')),
      show: about('Atribut angka di ujung barisnya, misalnya nilainya.', name('amounts')),
      limit: about('Banyaknya baris; bawaan 3.', upTo(10)),
      empty: about('true = tetap tampil bila kosong, dengan kalimat bahwa tidak ada yang perlu dikerjakan.', flag),
    },
  },
  low: {
    on: ['home'],
    about: 'Record yang angkanya sudah di bawah batasnya sendiri, misalnya persediaan di bawah minimumnya.',
    required: ['page', 'of', 'least'],
    props: {
      page,
      of: about('Atribut angkanya.', name('amounts')),
      least: about('Atribut dengan batasnya.', name('amounts')),
      where,
      title: text,
      limit: about('Banyaknya baris; bawaan 5.', upTo(20)),
    },
  },
  metric: {
    on: ['home'],
    about: 'Satu angka: jumlah record, atau jumlah sebuah atribut. Dengan date dan days: dalam sekian hari terakhir, dibandingkan sekian hari sebelumnya.',
    required: ['page'],
    props: {
      page,
      title: text,
      where,
      sum,
      date: about('Tanggal yang menentukan masuk periode mana.', name('dates')),
      days: about('Panjang periodenya dalam hari. Bawaan: rentang yang dipilih pengguna di kepala beranda.', { schema: { type: 'integer', minimum: 1, maximum: 366 } }),
      better: about('Naik itu baik (up, bawaan), buruk (down), atau tidak keduanya (none).', oneOf('up', 'down', 'none')),
      note: about('Kalimat di bawah angkanya; {count} = banyaknya record.', text),
      icon: about('Nama ikon lucide, misalnya Wallet.', { schema: { type: 'string', pattern: '^[A-Z][A-Za-z0-9]*$' } }),
      look: about('plain = kartu biasa, filled = berlatar warna utama, accent = bergaris warna utama, ring = lingkaran bagian dari semua record (perlu where).', oneOf('plain', 'filled', 'accent', 'ring')),
    },
  },
  trend: {
    on: ['home'],
    about: 'Record per hari, minggu, atau bulan: jumlahnya, atau jumlah sebuah atribut angka (sum).',
    required: ['page', 'by'],
    props: {
      page,
      by: about('Tanggal yang menentukan masuk periode mana.', name('dates')),
      title: text,
      where,
      per: about('Lebar satu periode; bawaan day.', oneOf('day', 'week', 'month')),
      last: about('Banyaknya periode. Tanpa per dan last: mengikuti rentang yang dipilih pengguna.', { schema: { type: 'integer', minimum: 2, maximum: 60 } }),
      sum,
      chart: about('Bentuknya; bawaan columns.', oneOf('columns', 'line', 'area')),
      total: about('true = jumlah seluruh periode di atas grafiknya, beserta selisihnya dari periode sebelumnya.', flag),
      compare: about('true = periode sebelumnya ikut digambar sebagai garis abu-abu tipis.', flag),
    },
  },
  breakdown: {
    on: ['home'],
    about: 'Jumlah record per nilai sebuah atribut.',
    required: ['page', 'by'],
    props: {
      page,
      by: name('attributes'),
      title: text,
      where,
      sum,
      values: about('Nilai yang ditampilkan beserta urutannya, termasuk yang jumlahnya nol. Bawaan: semua nilai yang ada.', { schema: { type: 'array', minItems: 1, uniqueItems: true, items: value } }),
      chart: about('bars = batang mendatar (bawaan), columns = batang tegak, donut = lingkaran, stacked = satu batang terbagi.', oneOf('bars', 'columns', 'donut', 'stacked')),
    },
  },
  recent: {
    on: ['home'],
    about: 'Record terbaru.',
    required: ['page'],
    props: {
      page,
      by: about('Tanggal yang menentukan mana yang terbaru. Bawaan: tanggal dibuatnya.', name('dates')),
      title: text,
      where,
      show: about('Atribut angka di ujung barisnya, misalnya nilainya.', name('amounts')),
      limit: about('Jumlah record; bawaan 5.', upTo(20)),
      look: about('list = baris (bawaan), timeline = garis waktu, tiles = kartu berjajar.', oneOf('list', 'timeline', 'tiles')),
    },
  },
  ranking: {
    on: ['home'],
    about: 'Yang paling banyak: record dikelompokkan menurut sebuah atribut atau rujukan, misalnya yang paling sering dipesan.',
    required: ['page', 'by'],
    props: {
      page,
      by: about('Atribut atau rujukan pengelompoknya; daftar.isian untuk isi baris sebuah daftar.', name('attributes')),
      sum,
      where,
      title: text,
      date: about('Tanggal yang menentukan periodenya. Tanpa ini: semua record.', name('dates')),
      days: about('Hanya sekian hari terakhir. Bawaan: rentang yang dipilih pengguna.', { schema: { type: 'integer', minimum: 1, maximum: 366 } }),
      limit: about('Banyaknya batang; bawaan 5.', upTo(20)),
    },
  },
};

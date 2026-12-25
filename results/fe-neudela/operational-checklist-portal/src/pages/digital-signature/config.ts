import type { ResourceConfig } from '../../resource/types';
import { digitalSignatureService } from '../../app/services';

export const config: ResourceConfig = {
  service: digitalSignatureService,
  lookups: {},
  list: {
    breadcrumb: ['Checklist Operasional', 'Tanda tangan'],
    title: 'Tanda tangan',
    subtitle: 'Cari dan lihat tanda tangan.',
    card: {
      title: 'Tanda tangan',
      description: 'Tanda tangan sebagai konfirmasi di dalam perusahaan, bukan tanda tangan tersertifikasi.',
      noun: ['tanda tangan', 'tanda tangan'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'signer',
      searchParam: 'signer.name',
      searchPlaceholder: 'Cari tanda tangan',
      emptyTitle: 'Belum ada tanda tangan',
      emptyBody: 'Tanda tangan tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      imageUrl: { path: 'imageUrl' },
      signer: { pick: ['signer.name'], empty: 'Tanda tangan' },
      signedAt: { path: 'signedAt' },
      removedAt: { path: 'removedAt' },
    },
    columns: [
      {
        key: 'imageUrl',
        label: 'Gambar',
        width: 84,
        render: 'file',
        empty: 'em-dash',
        file: { accept: ['image/jpeg', 'image/png'], fixed: true },
      },
      { key: 'signer', label: 'Oleh', render: 'primary', empty: 'em-dash' },
      { key: 'signedAt', label: 'Waktu', sortable: true, width: 170, render: 'datetime-stack' },
      { key: 'removedAt', label: 'Dihapus pada', sortable: true, width: 170, render: 'datetime-stack' },
    ],
    optionalColumns: [
      {
        key: 'checklistAnswer',
        label: 'Jawaban',
        width: 132,
        render: 'two-lines',
        empty: 'em-dash',
        from: { ref: 'checklistAnswer', text: 'Buka jawaban' },
      },
    ],
    sortOptions: [{ key: 'signedAt', label: 'Waktu' }, { key: 'removedAt', label: 'Dihapus pada' }],
    filterFields: [
      { key: 'signer', label: 'Oleh', type: 'text', param: 'signer.name', placeholder: 'Nama oleh' },
      { key: 'signedAt', label: 'Waktu', type: 'date' },
      { key: 'removedAt', label: 'Dihapus pada', type: 'date' },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {signer}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: { title: 'signer' },
  },
  detail: {
    idPrefix: 'digital-signature',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Tanda tangan',
    header: { title: 'signer.name' },
    loadingText: 'Memuat tanda tangan…',
    notFound: {
      title: 'Tanda tangan tidak ditemukan',
      alertTitle: 'Tidak ada tanda tangan di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [{ key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } }],
    overview: {
      stats: { label: 'Ringkasan tanda tangan', items: [] },
      main: [
        {
          block: 'key-value',
          title: 'Rincian',
          wide: true,
          items: [
            {
              label: 'Jawaban',
              path: 'checklistAnswer',
              value: { ref: 'checklistAnswer', text: 'Buka jawaban' },
              page: 'checklistAnswer',
            },
            { label: 'Oleh', path: 'signer', value: { pick: ['signer.name'] }, page: 'user' },
          ],
        },
      ],
      aside: [
        {
          block: 'key-value',
          title: 'Foto dan file',
          items: [{ label: 'Gambar', path: 'imageUrl', file: { accept: ['image/jpeg', 'image/png'], fixed: true } }],
        },
        {
          block: 'timeline',
          title: 'Waktu',
          items: [
            { key: 'signedAt', path: 'signedAt', icon: { icon: 'Clock3', size: 14 }, title: 'Waktu' },
            { key: 'removedAt', path: 'removedAt', icon: { icon: 'Clock3', size: 14 }, title: 'Dihapus pada' },
          ],
        },
      ],
    },
    collections: [],
  },
  within: [{ page: 'checklistAnswer', by: 'checklistAnswer', tab: 'digitalSignature' }],
};

import type { ResourceConfig } from '../../resource/types';
import { checklistAttachmentService } from '../../app/services';

export const config: ResourceConfig = {
  service: checklistAttachmentService,
  lookups: {},
  list: {
    breadcrumb: ['Checklist Operasional', 'Foto dan file'],
    title: 'Foto dan file',
    subtitle: 'Cari dan lihat foto dan file.',
    card: {
      title: 'Foto dan file',
      description: 'Foto atau file yang dilampirkan ke satu jawaban.',
      noun: ['foto dan file', 'foto dan file'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'fileName',
      searchParam: 'fileName',
      searchPlaceholder: 'Cari foto dan file menurut nama file',
      emptyTitle: 'Belum ada foto dan file',
      emptyBody: 'Foto dan file tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      fileUrl: { path: 'fileUrl' },
      fileName: { pick: ['fileName'], empty: 'Foto dan file' },
      uploadedBy: { pick: ['uploadedBy.name'] },
      fileType: { path: 'fileType' },
      uploadedAt: { path: 'uploadedAt' },
    },
    columns: [
      {
        key: 'fileUrl',
        label: 'Alamat file',
        width: 84,
        render: 'file',
        empty: 'em-dash',
        file: { accept: ['image/jpeg', 'image/png'], fixed: true },
      },
      { key: 'fileName', label: 'Nama file', sortable: true, render: 'primary', empty: 'em-dash' },
      { key: 'uploadedBy', label: 'Diunggah oleh', width: 132, render: 'two-lines', empty: 'em-dash' },
      { key: 'fileType', label: 'Jenis', sortable: true, width: 140, render: 'two-lines', empty: 'em-dash' },
      { key: 'uploadedAt', label: 'Diunggah pada', sortable: true, width: 170, render: 'datetime-stack' },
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
      {
        key: 'fileSize',
        label: 'Ukuran (byte)',
        sortable: true,
        width: 110,
        render: 'mono-plain',
        empty: 'em-dash',
        from: { path: 'fileSize' },
      },
      {
        key: 'removedAt',
        label: 'Dihapus pada',
        sortable: true,
        width: 170,
        render: 'datetime-stack',
        from: { path: 'removedAt' },
      },
    ],
    sortOptions: [
      { key: 'fileName', label: 'Nama file' },
      { key: 'fileType', label: 'Jenis' },
      { key: 'uploadedAt', label: 'Diunggah pada' },
    ],
    filterFields: [
      { key: 'fileName', label: 'Nama file', type: 'text' },
      {
        key: 'uploadedBy',
        label: 'Diunggah oleh',
        type: 'text',
        param: 'uploadedBy.name',
        placeholder: 'Nama diunggah oleh',
      },
      { key: 'fileType', label: 'Jenis', type: 'text' },
      { key: 'uploadedAt', label: 'Diunggah pada', type: 'date' },
      { key: 'removedAt', label: 'Dihapus pada', type: 'date' },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {fileName}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: {
      title: 'fileName',
      subtitle: { parts: [{ expr: { path: 'uploadedBy' } }, { expr: { path: 'fileType' } }], sep: ' · ' },
    },
  },
  detail: {
    idPrefix: 'checklist-attachment',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Foto dan file',
    header: { title: 'fileName' },
    loadingText: 'Memuat foto dan file…',
    notFound: {
      title: 'Foto dan file tidak ditemukan',
      alertTitle: 'Tidak ada foto dan file di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [{ key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } }],
    overview: {
      stats: { label: 'Ringkasan foto dan file', items: [] },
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
            { label: 'Diunggah oleh', path: 'uploadedBy', value: { pick: ['uploadedBy.name'] }, page: 'user' },
            { label: 'Jenis', path: 'fileType' },
            { label: 'Ukuran (byte)', path: 'fileSize' },
          ],
        },
      ],
      aside: [
        {
          block: 'key-value',
          title: 'Foto dan file',
          items: [{ label: 'Alamat file', path: 'fileUrl', file: { accept: ['image/jpeg', 'image/png'], fixed: true } }],
        },
        {
          block: 'timeline',
          title: 'Waktu',
          items: [
            { key: 'uploadedAt', path: 'uploadedAt', icon: { icon: 'Clock3', size: 14 }, title: 'Diunggah pada' },
            { key: 'removedAt', path: 'removedAt', icon: { icon: 'Clock3', size: 14 }, title: 'Dihapus pada' },
          ],
        },
      ],
    },
    collections: [],
  },
  within: [{ page: 'checklistAnswer', by: 'checklistAnswer', tab: 'checklistAttachment' }],
};

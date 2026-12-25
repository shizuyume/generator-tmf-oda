import type { ResourceConfig } from '../../resource/types';
import { checklistAnswerService } from '../../app/services';

export const config: ResourceConfig = {
  service: checklistAnswerService,
  lookups: {},
  list: {
    breadcrumb: ['Checklist Operasional', 'Jawaban'],
    title: 'Jawaban',
    subtitle: 'Cari dan lihat jawaban.',
    card: {
      title: 'Jawaban',
      description: 'Jawaban atas satu pertanyaan.',
      noun: ['jawaban', 'jawaban'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'fieldCode',
      searchParam: 'fieldCode',
      searchPlaceholder: 'Cari jawaban menurut pertanyaan',
      emptyTitle: 'Belum ada jawaban',
      emptyBody: 'Jawaban tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      fieldCode: { pick: ['fieldCode'], empty: 'Jawaban' },
      checklistSubmission: { pick: ['checklistSubmission.name'] },
      filledBy: { pick: ['filledBy.name'] },
    },
    columns: [
      { key: 'fieldCode', label: 'Pertanyaan', sortable: true, render: 'primary', empty: 'em-dash' },
      { key: 'checklistSubmission', label: 'Pengiriman', width: 132, render: 'two-lines', empty: 'em-dash' },
      { key: 'filledBy', label: 'Diisi oleh', width: 132, render: 'two-lines', empty: 'em-dash' },
    ],
    optionalColumns: [
      {
        key: 'value',
        label: 'Jawaban',
        sortable: true,
        width: 240,
        render: 'two-lines',
        empty: 'em-dash',
        from: { path: 'value' },
      },
      {
        key: 'notApplicable',
        label: 'Tidak berlaku',
        sortable: true,
        width: 110,
        render: 'primary-plain',
        empty: 'em-dash',
        from: { yesNo: 'notApplicable' },
      },
      {
        key: 'filledAt',
        label: 'Diisi pada',
        sortable: true,
        width: 170,
        render: 'datetime-stack',
        from: { path: 'filledAt' },
      },
      {
        key: 'selectedOption',
        label: 'Pilihan',
        width: 130,
        render: 'count-badge',
        from: { count: 'selectedOption' },
        badge: { icon: 'ListTree', one: 'pilihan', many: 'pilihan' },
      },
    ],
    sortOptions: [{ key: 'fieldCode', label: 'Pertanyaan' }],
    filterFields: [
      { key: 'fieldCode', label: 'Pertanyaan', type: 'text' },
      {
        key: 'checklistSubmission',
        label: 'Pengiriman',
        type: 'text',
        param: 'checklistSubmission.name',
        placeholder: 'Nama pengiriman',
      },
      { key: 'filledBy', label: 'Diisi oleh', type: 'text', param: 'filledBy.name', placeholder: 'Nama diisi oleh' },
      { key: 'value', label: 'Jawaban', type: 'text' },
      { key: 'filledAt', label: 'Diisi pada', type: 'date' },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {fieldCode}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: {
      title: 'fieldCode',
      subtitle: { parts: [{ expr: { path: 'checklistSubmission' } }, { expr: { path: 'filledBy' } }], sep: ' · ' },
    },
  },
  detail: {
    idPrefix: 'checklist-answer',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Jawaban',
    header: { title: 'fieldCode' },
    loadingText: 'Memuat jawaban…',
    notFound: {
      title: 'Jawaban tidak ditemukan',
      alertTitle: 'Tidak ada jawaban di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [
      { key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } },
      { key: 'selectedOption', label: 'Pilihan', icon: { icon: 'ListTree', size: 15 }, count: 'selectedOption' },
    ],
    overview: {
      stats: {
        label: 'Ringkasan jawaban',
        items: [
          {
            key: 'selectedOption',
            label: 'Pilihan',
            icon: { icon: 'ListTree', size: 14 },
            value: { count: 'selectedOption' },
            hint: { ifAny: 'selectedOption', then: 'Ada', else: 'Belum ada pilihan' },
            goTo: 'selectedOption',
            ariaLabel: {
              format: '{0}, buka tab Pilihan',
              args: [{ plural: { count: 'selectedOption' }, one: 'pilihan', many: 'pilihan' }],
            },
          },
        ],
      },
      main: [
        {
          block: 'key-value',
          title: 'Rincian',
          wide: true,
          items: [
            {
              label: 'Pengiriman',
              path: 'checklistSubmission',
              value: { pick: ['checklistSubmission.name'] },
              page: 'checklistSubmission',
            },
            { label: 'Diisi oleh', path: 'filledBy', value: { pick: ['filledBy.name'] }, page: 'user' },
            { label: 'Jawaban', path: 'value' },
            { label: 'Tidak berlaku', path: 'notApplicable', value: { yesNo: 'notApplicable' } },
          ],
        },
      ],
      aside: [
        {
          block: 'timeline',
          title: 'Waktu',
          items: [{ key: 'filledAt', path: 'filledAt', icon: { icon: 'Clock3', size: 14 }, title: 'Diisi pada' }],
        },
      ],
    },
    collections: [
      {
        tab: 'selectedOption',
        source: 'selectedOption',
        title: 'Pilihan',
        count: { one: 'pilihan', many: 'pilihan' },
        search: { label: 'Cari pilihan', placeholder: 'Cari pilihan' },
        defaultView: 'table',
        card: {
          icon: { icon: 'ListTree', size: 18 },
          title: { pick: ['value'], empty: 'Pilihan {n}' },
          subtitle: { text: 'Pilihan' },
          fields: [],
        },
        columns: [{ key: 'value', label: 'Pilihan', render: 'two-lines', empty: 'em-dash' }],
      },
    ],
  },
  related: [
    {
      key: 'checklistAttachment',
      page: 'checklistAttachment',
      by: 'checklistAnswer',
      label: 'Foto dan file',
      load: () => import('../checklist-attachment/config'),
    },
    {
      key: 'digitalSignature',
      page: 'digitalSignature',
      by: 'checklistAnswer',
      label: 'Tanda tangan',
      load: () => import('../digital-signature/config'),
    },
  ],
  within: [{ page: 'checklistSubmission', by: 'checklistSubmission', tab: 'checklistAnswer' }],
};

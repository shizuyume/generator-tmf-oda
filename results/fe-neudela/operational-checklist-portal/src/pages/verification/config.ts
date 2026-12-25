import type { ResourceConfig } from '../../resource/types';
import { verificationService } from '../../app/services';

export const config: ResourceConfig = {
  service: verificationService,
  lookups: {},
  list: {
    breadcrumb: ['Checklist Operasional', 'Hasil pemeriksaan'],
    title: 'Hasil pemeriksaan',
    subtitle: 'Cari dan lihat hasil pemeriksaan.',
    card: {
      title: 'Hasil pemeriksaan',
      description: 'Keputusan supervisor atas isian yang dikirim. Tidak bisa diubah lagi.',
      noun: ['hasil pemeriksaan', 'hasil pemeriksaan'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'checklistSubmission',
      searchParam: ['checklistSubmission.name', 'verifier.name'],
      searchPlaceholder: 'Cari pengiriman…',
      emptyTitle: 'Belum ada hasil pemeriksaan',
      emptyBody: 'Hasil pemeriksaan tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      checklistSubmission: { pick: ['checklistSubmission.name'], empty: 'Hasil pemeriksaan' },
      verifier: { pick: ['verifier.name'] },
      decision: { path: 'decision' },
      decidedAt: { path: 'decidedAt' },
    },
    columns: [
      { key: 'checklistSubmission', label: 'Pengiriman', render: 'primary', empty: 'em-dash' },
      { key: 'verifier', label: 'Oleh', width: 132, render: 'two-lines', empty: 'em-dash' },
      {
        key: 'decision',
        label: 'Keputusan',
        sortable: true,
        width: 172,
        render: 'primary-plain',
        empty: 'em-dash',
        value: {
          oneOf: 'decision',
          labels: { approve: 'Disetujui', request_revision: 'Perlu diperbaiki', reject: 'Ditolak' },
        },
      },
      { key: 'decidedAt', label: 'Waktu', sortable: true, width: 170, render: 'datetime-stack' },
    ],
    optionalColumns: [
      {
        key: 'note',
        label: 'Catatan',
        sortable: true,
        width: 240,
        render: 'two-lines',
        empty: 'em-dash',
        from: { path: 'note' },
      },
      {
        key: 'level',
        label: 'Tingkat',
        sortable: true,
        width: 110,
        render: 'mono-plain',
        empty: 'em-dash',
        from: { path: 'level' },
      },
      {
        key: 'flaggedField',
        label: 'Yang perlu diperbaiki',
        width: 130,
        render: 'count-badge',
        from: { count: 'flaggedField' },
        badge: { icon: 'ListTree', one: 'yang perlu diperbaiki', many: 'yang perlu diperbaiki' },
      },
    ],
    sortOptions: [{ key: 'decision', label: 'Keputusan' }, { key: 'decidedAt', label: 'Waktu' }],
    filterFields: [
      {
        key: 'checklistSubmission',
        label: 'Pengiriman',
        type: 'text',
        param: 'checklistSubmission.name',
        placeholder: 'Nama pengiriman',
      },
      { key: 'verifier', label: 'Oleh', type: 'text', param: 'verifier.name', placeholder: 'Nama oleh' },
      {
        key: 'decision',
        label: 'Keputusan',
        type: 'options',
        options: [
          { value: 'approve', label: 'Disetujui' },
          { value: 'request_revision', label: 'Perlu diperbaiki' },
          { value: 'reject', label: 'Ditolak' },
        ],
      },
      { key: 'note', label: 'Catatan', type: 'text' },
      { key: 'decidedAt', label: 'Waktu', type: 'date' },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {checklistSubmission}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: {
      title: 'checklistSubmission',
      subtitle: {
        parts: [
          { expr: { path: 'verifier' } },
          {
            expr: {
              oneOf: 'decision',
              labels: { approve: 'Disetujui', request_revision: 'Perlu diperbaiki', reject: 'Ditolak' },
            },
          },
        ],
        sep: ' · ',
      },
    },
  },
  detail: {
    idPrefix: 'verification',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Hasil pemeriksaan',
    header: {
      title: 'checklistSubmission.name',
      titleFrom: {
        parts: [{ expr: { path: 'checklistSubmission.name' } }, { expr: { path: 'verifier.name' } }],
        sep: ' · ',
      },
    },
    loadingText: 'Memuat hasil pemeriksaan…',
    notFound: {
      title: 'Hasil pemeriksaan tidak ditemukan',
      alertTitle: 'Tidak ada hasil pemeriksaan di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [
      { key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } },
      {
        key: 'flaggedField',
        label: 'Yang perlu diperbaiki',
        icon: { icon: 'ListTree', size: 15 },
        count: 'flaggedField',
      },
    ],
    overview: {
      stats: {
        label: 'Ringkasan hasil pemeriksaan',
        items: [
          {
            key: 'flaggedField',
            label: 'Yang perlu diperbaiki',
            icon: { icon: 'ListTree', size: 14 },
            value: { count: 'flaggedField' },
            hint: { ifAny: 'flaggedField', then: 'Ada', else: 'Belum ada yang perlu diperbaiki' },
            goTo: 'flaggedField',
            ariaLabel: {
              format: '{0}, buka tab Yang perlu diperbaiki',
              args: [{ plural: { count: 'flaggedField' }, one: 'yang perlu diperbaiki', many: 'yang perlu diperbaiki' }],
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
            { label: 'Oleh', path: 'verifier', value: { pick: ['verifier.name'] }, page: 'user' },
            {
              label: 'Keputusan',
              path: 'decision',
              value: {
                oneOf: 'decision',
                labels: { approve: 'Disetujui', request_revision: 'Perlu diperbaiki', reject: 'Ditolak' },
              },
            },
            { label: 'Catatan', path: 'note' },
            { label: 'Tingkat', path: 'level' },
          ],
        },
      ],
      aside: [
        {
          block: 'timeline',
          title: 'Waktu',
          items: [{ key: 'decidedAt', path: 'decidedAt', icon: { icon: 'Clock3', size: 14 }, title: 'Waktu' }],
        },
      ],
    },
    collections: [
      {
        tab: 'flaggedField',
        source: 'flaggedField',
        title: 'Yang perlu diperbaiki',
        count: { one: 'yang perlu diperbaiki', many: 'yang perlu diperbaiki' },
        search: { label: 'Cari yang perlu diperbaiki', placeholder: 'Cari yang perlu diperbaiki' },
        defaultView: 'table',
        card: {
          icon: { icon: 'ListTree', size: 18 },
          title: { pick: ['fieldCode'], empty: 'Yang perlu diperbaiki {n}' },
          subtitle: { text: 'Yang perlu diperbaiki' },
          fields: [{ label: 'Catatan', value: { path: 'note' } }],
        },
        columns: [
          { key: 'fieldCode', label: 'Pertanyaan', render: 'two-lines', empty: 'em-dash' },
          { key: 'note', label: 'Catatan', render: 'lines', empty: 'em-dash' },
        ],
      },
    ],
  },
  within: [{ page: 'checklistSubmission', by: 'checklistSubmission', tab: 'verification' }],
};

import type { ResourceConfig } from '../../resource/types';
import { requestHistoryService } from '../../app/services';

export const config: ResourceConfig = {
  service: requestHistoryService,
  lookups: {},
  list: {
    breadcrumb: ['JAHRA Talent Management Platform', 'Riwayat status pengajuan'],
    title: 'Riwayat status pengajuan',
    subtitle: 'Cari dan lihat riwayat status pengajuan.',
    card: {
      title: 'Riwayat status pengajuan',
      noun: ['riwayat status pengajuan', 'riwayat status pengajuan'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'toStatus',
      searchParam: ['actor.name', 'reason'],
      searchPlaceholder: 'Cari nama orang atau alasan',
      emptyTitle: 'Belum ada riwayat status pengajuan',
      emptyBody: 'Riwayat status pengajuan tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      toStatus: {
        oneOf: 'toStatus',
        labels: {
          pending: 'Pending',
          approved: 'Disetujui',
          rejected: 'Ditolak',
          cancelled: 'Dibatalkan',
          closed: 'Selesai (SPJ ditutup)',
        },
      },
      request: { pick: ['request.name'] },
      actor: { pick: ['actor.name'] },
      occurredAt: { path: 'occurredAt' },
    },
    columns: [
      { key: 'toStatus', label: 'Status', sortable: true, render: 'primary', empty: 'em-dash' },
      { key: 'request', label: 'Pengajuan', width: 132, render: 'two-lines', empty: 'em-dash' },
      { key: 'actor', label: 'Oleh', width: 132, render: 'two-lines', empty: 'em-dash' },
      { key: 'occurredAt', label: 'Waktu', sortable: true, width: 170, render: 'datetime-stack' },
    ],
    optionalColumns: [
      {
        key: 'fromStatus',
        label: 'Status sebelumnya',
        sortable: true,
        width: 212,
        render: 'primary-plain',
        empty: 'em-dash',
        from: { path: 'fromStatus' },
        value: {
          oneOf: 'fromStatus',
          labels: {
            pending: 'Pending',
            approved: 'Disetujui',
            rejected: 'Ditolak',
            cancelled: 'Dibatalkan',
            closed: 'Selesai (SPJ ditutup)',
          },
        },
      },
      {
        key: 'reason',
        label: 'Alasan',
        sortable: true,
        width: 240,
        render: 'two-lines',
        empty: 'em-dash',
        from: { path: 'reason' },
      },
    ],
    sortOptions: [{ key: 'toStatus', label: 'Status' }, { key: 'occurredAt', label: 'Waktu' }],
    filterFields: [
      {
        key: 'toStatus',
        label: 'Status',
        type: 'options',
        options: [
          { value: 'pending', label: 'Pending' },
          { value: 'approved', label: 'Disetujui' },
          { value: 'rejected', label: 'Ditolak' },
          { value: 'cancelled', label: 'Dibatalkan' },
          { value: 'closed', label: 'Selesai (SPJ ditutup)' },
        ],
      },
      { key: 'request', label: 'Pengajuan', type: 'text', param: 'request.name', placeholder: 'Nama pengajuan' },
      { key: 'actor', label: 'Oleh', type: 'text', param: 'actor.name', placeholder: 'Nama oleh' },
      {
        key: 'fromStatus',
        label: 'Status sebelumnya',
        type: 'options',
        options: [
          { value: 'pending', label: 'Pending' },
          { value: 'approved', label: 'Disetujui' },
          { value: 'rejected', label: 'Ditolak' },
          { value: 'cancelled', label: 'Dibatalkan' },
          { value: 'closed', label: 'Selesai (SPJ ditutup)' },
        ],
      },
      { key: 'occurredAt', label: 'Waktu', type: 'date' },
      { key: 'reason', label: 'Alasan', type: 'text' },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {toStatus}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: {
      title: 'toStatus',
      subtitle: { parts: [{ expr: { path: 'request' } }, { expr: { path: 'actor' } }], sep: ' · ' },
      meta: { dateTime: 'occurredAt' },
    },
  },
  detail: {
    idPrefix: 'request-history',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Riwayat status pengajuan',
    header: {
      title: 'toStatus',
      titleFrom: {
        parts: [
          {
            expr: {
              oneOf: 'toStatus',
              labels: {
                pending: 'Pending',
                approved: 'Disetujui',
                rejected: 'Ditolak',
                cancelled: 'Dibatalkan',
                closed: 'Selesai (SPJ ditutup)',
              },
            },
          },
        ],
        sep: ' · ',
      },
    },
    loadingText: 'Memuat riwayat status pengajuan…',
    notFound: {
      title: 'Riwayat status pengajuan tidak ditemukan',
      alertTitle: 'Tidak ada riwayat status pengajuan di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [{ key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } }],
    overview: {
      stats: { label: 'Ringkasan riwayat status pengajuan', items: [] },
      main: [
        {
          block: 'key-value',
          title: 'Rincian',
          wide: true,
          items: [
            { label: 'Pengajuan', path: 'request', value: { pick: ['request.name'] }, page: 'request' },
            { label: 'Oleh', path: 'actor', value: { pick: ['actor.name'] }, page: 'user' },
            {
              label: 'Status sebelumnya',
              path: 'fromStatus',
              value: {
                oneOf: 'fromStatus',
                labels: {
                  pending: 'Pending',
                  approved: 'Disetujui',
                  rejected: 'Ditolak',
                  cancelled: 'Dibatalkan',
                  closed: 'Selesai (SPJ ditutup)',
                },
              },
            },
            { label: 'Alasan', path: 'reason' },
          ],
        },
      ],
      aside: [
        {
          block: 'timeline',
          title: 'Waktu',
          items: [{ key: 'occurredAt', path: 'occurredAt', icon: { icon: 'Clock3', size: 14 }, title: 'Waktu' }],
        },
      ],
    },
    collections: [],
  },
  within: [{ page: 'request', by: 'request', tab: 'requestHistory' }],
};

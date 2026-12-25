import type { ResourceConfig } from '../../resource/types';
import { notificationService } from '../../app/services';

export const config: ResourceConfig = {
  service: notificationService,
  lookups: {},
  list: {
    breadcrumb: ['Checklist Operasional', 'Notifikasi'],
    title: 'Notifikasi',
    subtitle: 'Cari dan lihat notifikasi.',
    card: {
      title: 'Notifikasi',
      description: 'Notifikasi yang dikirim sistem, dan apakah sampai.',
      noun: ['notifikasi', 'notifikasi'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'message',
      searchParam: 'message',
      searchPlaceholder: 'Cari notifikasi menurut pesan',
      emptyTitle: 'Belum ada notifikasi',
      emptyBody: 'Notifikasi tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      message: { pick: ['message'], empty: 'Notifikasi' },
      status: { path: 'status' },
      notificationRule: { pick: ['notificationRule.name'] },
      recipient: { pick: ['recipient.name'] },
      checklist: { pick: ['checklist.name'] },
    },
    columns: [
      { key: 'message', label: 'Pesan', sortable: true, render: 'primary', empty: 'em-dash' },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        width: 110,
        render: 'primary-plain',
        empty: 'em-dash',
        value: { oneOf: 'status', labels: { pending: 'Menunggu', sent: 'Terkirim', failed: 'Gagal' } },
      },
      { key: 'notificationRule', label: 'Aturan', width: 132, render: 'two-lines', empty: 'em-dash' },
      { key: 'recipient', label: 'Penerima', width: 132, render: 'two-lines', empty: 'em-dash' },
      { key: 'checklist', label: 'Checklist', width: 132, render: 'two-lines', empty: 'em-dash' },
    ],
    optionalColumns: [
      {
        key: 'sentAt',
        label: 'Dikirim pada',
        sortable: true,
        width: 170,
        render: 'datetime-stack',
        from: { path: 'sentAt' },
      },
    ],
    sortOptions: [{ key: 'message', label: 'Pesan' }, { key: 'status', label: 'Status' }],
    filterFields: [
      { key: 'message', label: 'Pesan', type: 'text' },
      {
        key: 'notificationRule',
        label: 'Aturan',
        type: 'text',
        param: 'notificationRule.name',
        placeholder: 'Nama aturan',
      },
      { key: 'recipient', label: 'Penerima', type: 'text', param: 'recipient.name', placeholder: 'Nama penerima' },
      { key: 'checklist', label: 'Checklist', type: 'text', param: 'checklist.name', placeholder: 'Nama checklist' },
      { key: 'sentAt', label: 'Dikirim pada', type: 'date' },
      {
        key: 'status',
        label: 'Status',
        type: 'options',
        options: [
          { value: 'pending', label: 'Menunggu' },
          { value: 'sent', label: 'Terkirim' },
          { value: 'failed', label: 'Gagal' },
        ],
      },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {message}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: {
      title: 'message',
      badge: 'status',
      subtitle: { parts: [{ expr: { path: 'notificationRule' } }, { expr: { path: 'recipient' } }], sep: ' · ' },
    },
  },
  detail: {
    idPrefix: 'notification',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Notifikasi',
    header: { title: 'message' },
    loadingText: 'Memuat notifikasi…',
    notFound: {
      title: 'Notifikasi tidak ditemukan',
      alertTitle: 'Tidak ada notifikasi di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [{ key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } }],
    overview: {
      stats: { label: 'Ringkasan notifikasi', items: [] },
      main: [
        {
          block: 'key-value',
          title: 'Rincian',
          wide: true,
          items: [
            {
              label: 'Aturan',
              path: 'notificationRule',
              value: { pick: ['notificationRule.name'] },
              page: 'notificationRule',
            },
            { label: 'Penerima', path: 'recipient', value: { pick: ['recipient.name'] }, page: 'user' },
            { label: 'Checklist', path: 'checklist', value: { pick: ['checklist.name'] }, page: 'checklist' },
            {
              label: 'Status',
              path: 'status',
              value: { oneOf: 'status', labels: { pending: 'Menunggu', sent: 'Terkirim', failed: 'Gagal' } },
            },
          ],
        },
      ],
      aside: [
        {
          block: 'timeline',
          title: 'Waktu',
          items: [{ key: 'sentAt', path: 'sentAt', icon: { icon: 'Clock3', size: 14 }, title: 'Dikirim pada' }],
        },
      ],
    },
    collections: [],
  },
  within: [
    { page: 'user', by: 'recipient', tab: 'notification' },
    { page: 'checklist', by: 'checklist', tab: 'notification' },
    { page: 'notificationRule', by: 'notificationRule', tab: 'notification' },
  ],
};

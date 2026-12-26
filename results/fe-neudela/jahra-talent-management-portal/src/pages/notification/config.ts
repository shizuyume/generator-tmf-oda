import type { ResourceConfig } from '../../resource/types';
import { notificationService } from '../../app/services';

export const config: ResourceConfig = {
  service: notificationService,
  lookups: {},
  list: {
    breadcrumb: ['JAHRA Talent Management Platform', 'Notifikasi'],
    title: 'Notifikasi',
    subtitle: 'Cari dan lihat notifikasi.',
    card: {
      title: 'Notifikasi',
      description: 'Pemberitahuan untuk satu orang.',
      noun: ['notifikasi', 'notifikasi'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'name',
      searchParam: 'name',
      searchPlaceholder: 'Cari notifikasi menurut judul',
      emptyTitle: 'Belum ada notifikasi',
      emptyBody: 'Notifikasi tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      name: { pick: ['name'], empty: 'Notifikasi' },
      status: { path: 'status' },
      recipient: { pick: ['recipient.name'] },
      category: { path: 'category' },
    },
    columns: [
      { key: 'name', label: 'Judul', sortable: true, render: 'primary', empty: 'em-dash' },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        width: 129,
        render: 'primary-plain',
        empty: 'em-dash',
        value: { oneOf: 'status', labels: { unread: 'Belum dibaca', read: 'Sudah dibaca' } },
      },
      { key: 'recipient', label: 'Penerima', width: 132, render: 'two-lines', empty: 'em-dash' },
      {
        key: 'category',
        label: 'Jenis',
        sortable: true,
        width: 172,
        render: 'primary-plain',
        empty: 'em-dash',
        value: {
          oneOf: 'category',
          labels: {
            approval: 'Pengajuan',
            hiring: 'Hire request',
            client_registration: 'Registrasi klien',
            assignment: 'Penugasan',
            calendar: 'Kalender',
          },
        },
      },
    ],
    optionalColumns: [
      {
        key: 'message',
        label: 'Isi',
        sortable: true,
        width: 240,
        render: 'two-lines',
        empty: 'em-dash',
        from: { path: 'message' },
      },
      {
        key: 'emailedAt',
        label: 'Email dikirim',
        sortable: true,
        width: 170,
        render: 'datetime-stack',
        from: { path: 'emailedAt' },
      },
      {
        key: 'readAt',
        label: 'Dibaca pada',
        sortable: true,
        width: 170,
        render: 'datetime-stack',
        from: { path: 'readAt' },
      },
    ],
    sortOptions: [
      { key: 'name', label: 'Judul' },
      { key: 'status', label: 'Status' },
      { key: 'category', label: 'Jenis' },
    ],
    filterFields: [
      { key: 'name', label: 'Judul', type: 'text' },
      { key: 'recipient', label: 'Penerima', type: 'text', param: 'recipient.name', placeholder: 'Nama penerima' },
      { key: 'message', label: 'Isi', type: 'text' },
      {
        key: 'category',
        label: 'Jenis',
        type: 'options',
        options: [
          { value: 'approval', label: 'Pengajuan' },
          { value: 'hiring', label: 'Hire request' },
          { value: 'client_registration', label: 'Registrasi klien' },
          { value: 'assignment', label: 'Penugasan' },
          { value: 'calendar', label: 'Kalender' },
        ],
      },
      { key: 'emailedAt', label: 'Email dikirim', type: 'date' },
      {
        key: 'status',
        label: 'Status',
        type: 'options',
        options: [{ value: 'unread', label: 'Belum dibaca' }, { value: 'read', label: 'Sudah dibaca' }],
      },
      { key: 'readAt', label: 'Dibaca pada', type: 'date' },
    ],
    rowActions: [
      {
        key: 'view',
        label: 'Lihat detail',
        ariaLabel: 'Lihat {name}',
        icon: { icon: 'Eye', size: 16 },
        tone: 'brand',
        action: 'open-detail',
      },
    ],
    mobileCard: {
      title: 'name',
      badge: 'status',
      subtitle: {
        parts: [
          { expr: { path: 'recipient' } },
          {
            expr: {
              oneOf: 'category',
              labels: {
                approval: 'Pengajuan',
                hiring: 'Hire request',
                client_registration: 'Registrasi klien',
                assignment: 'Penugasan',
                calendar: 'Kalender',
              },
            },
          },
        ],
        sep: ' · ',
      },
    },
  },
  detail: {
    idPrefix: 'notification',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Notifikasi',
    header: { title: 'name' },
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
            { label: 'Penerima', path: 'recipient', value: { pick: ['recipient.name'] }, page: 'user' },
            { label: 'Isi', path: 'message' },
            {
              label: 'Jenis',
              path: 'category',
              value: {
                oneOf: 'category',
                labels: {
                  approval: 'Pengajuan',
                  hiring: 'Hire request',
                  client_registration: 'Registrasi klien',
                  assignment: 'Penugasan',
                  calendar: 'Kalender',
                },
              },
            },
            {
              label: 'Status',
              path: 'status',
              value: { oneOf: 'status', labels: { unread: 'Belum dibaca', read: 'Sudah dibaca' } },
            },
          ],
        },
      ],
      aside: [
        {
          block: 'timeline',
          title: 'Waktu',
          items: [
            { key: 'emailedAt', path: 'emailedAt', icon: { icon: 'Clock3', size: 14 }, title: 'Email dikirim' },
            { key: 'readAt', path: 'readAt', icon: { icon: 'Clock3', size: 14 }, title: 'Dibaca pada' },
          ],
        },
      ],
    },
    collections: [],
  },
  status: 'status',
  actions: [
    {
      name: 'markRead',
      label: 'Tandai sudah dibaca',
      icon: { icon: 'CheckCheck', size: 16 },
      tone: 'neutral',
      from: ['unread'],
      toast: 'Perubahan disimpan.',
    },
  ],
  within: [{ page: 'user', by: 'recipient', tab: 'notification' }],
};

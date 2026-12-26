import type { ResourceConfig } from '../../resource/types';
import { menuService } from '../../app/services';

export const config: ResourceConfig = {
  service: menuService,
  lookups: {},
  list: {
    breadcrumb: ['JAHRA Talent Management Platform', 'Menu'],
    title: 'Menu',
    subtitle: 'Cari dan lihat menu.',
    card: {
      title: 'Menu',
      description: 'Menu aplikasi yang bisa diberi izin per role.',
      noun: ['menu', 'menu'],
      minTableWidth: 860,
      buttonActionVariant: 'menu',
      rowLabel: 'name',
      searchParam: 'name',
      searchPlaceholder: 'Cari menu menurut nama',
      emptyTitle: 'Belum ada menu',
      emptyBody: 'Menu tampil di sini begitu ada.',
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    rowFrom: {
      id: { path: 'id' },
      name: { pick: ['name'], empty: 'Menu' },
      parent: { pick: ['parent.name'] },
      module: { path: 'module' },
      displayOrder: { path: 'displayOrder' },
    },
    columns: [
      { key: 'name', label: 'Nama', sortable: true, render: 'primary', empty: 'em-dash' },
      { key: 'parent', label: 'Menu induk', width: 132, render: 'two-lines', empty: 'em-dash' },
      {
        key: 'module',
        label: 'Kelompok',
        sortable: true,
        width: 110,
        render: 'primary-plain',
        empty: 'em-dash',
        value: { oneOf: 'module', labels: { employee: 'Karyawan', admin: 'Admin', client: 'Klien', shared: 'Bersama' } },
      },
      { key: 'displayOrder', label: 'Urutan', sortable: true, width: 110, render: 'mono-plain', empty: 'em-dash' },
    ],
    optionalColumns: [
      {
        key: 'icon',
        label: 'Ikon',
        sortable: true,
        width: 140,
        render: 'two-lines',
        empty: 'em-dash',
        from: { path: 'icon' },
      },
      {
        key: 'route',
        label: 'Alamat',
        sortable: true,
        width: 140,
        render: 'two-lines',
        empty: 'em-dash',
        from: { path: 'route' },
      },
      {
        key: 'isActive',
        label: 'Aktif',
        sortable: true,
        width: 110,
        render: 'primary-plain',
        empty: 'em-dash',
        from: { yesNo: 'isActive' },
      },
    ],
    sortOptions: [
      { key: 'name', label: 'Nama' },
      { key: 'module', label: 'Kelompok' },
      { key: 'displayOrder', label: 'Urutan' },
    ],
    filterFields: [
      { key: 'name', label: 'Nama', type: 'text' },
      { key: 'parent', label: 'Menu induk', type: 'text', param: 'parent.name', placeholder: 'Nama menu induk' },
      {
        key: 'module',
        label: 'Kelompok',
        type: 'options',
        options: [
          { value: 'employee', label: 'Karyawan' },
          { value: 'admin', label: 'Admin' },
          { value: 'client', label: 'Klien' },
          { value: 'shared', label: 'Bersama' },
        ],
      },
      { key: 'icon', label: 'Ikon', type: 'text' },
      { key: 'route', label: 'Alamat', type: 'text' },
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
      subtitle: {
        parts: [
          { expr: { path: 'parent' } },
          {
            expr: {
              oneOf: 'module',
              labels: { employee: 'Karyawan', admin: 'Admin', client: 'Klien', shared: 'Bersama' },
            },
          },
        ],
        sep: ' · ',
      },
    },
  },
  detail: {
    idPrefix: 'menu',
    tabsAriaLabel: 'Bagian data',
    breadcrumbRoot: 'Menu',
    header: { title: 'name' },
    loadingText: 'Memuat menu…',
    notFound: {
      title: 'Menu tidak ditemukan',
      alertTitle: 'Tidak ada menu di alamat ini',
      alertDescription: 'Mungkin sudah dihapus, tautannya tidak lengkap, atau bukan termasuk yang bisa Anda lihat.',
    },
    tabs: [{ key: 'overview', label: 'Ringkasan', icon: { icon: 'FileText', size: 15 } }],
    overview: {
      stats: { label: 'Ringkasan menu', items: [] },
      main: [
        {
          block: 'key-value',
          title: 'Rincian',
          wide: true,
          items: [
            { label: 'Menu induk', path: 'parent', value: { pick: ['parent.name'] }, page: 'menu' },
            {
              label: 'Kelompok',
              path: 'module',
              value: {
                oneOf: 'module',
                labels: { employee: 'Karyawan', admin: 'Admin', client: 'Klien', shared: 'Bersama' },
              },
            },
            { label: 'Ikon', path: 'icon' },
            { label: 'Alamat', path: 'route' },
            { label: 'Urutan', path: 'displayOrder' },
            { label: 'Aktif', path: 'isActive', value: { yesNo: 'isActive' } },
          ],
        },
      ],
      aside: [],
    },
    collections: [],
  },
  related: [
    { key: 'menu', page: 'menu', by: 'parent', label: 'Menu', load: () => import('../menu/config') },
    {
      key: 'roleMenuPermission',
      page: 'roleMenuPermission',
      by: 'menu',
      label: 'Hak akses menu',
      load: () => import('../role-menu-permission/config'),
    },
  ],
};

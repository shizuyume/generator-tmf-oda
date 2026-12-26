// The pages of this app as the Overview uses them: where each one is, what its records are called and
// where to read them.
import { orderService, productService } from './services';
import type { PageInfo } from '../pages/overview/records';

export const PAGES: Record<string, PageInfo> = {
  order: {
    path: '/order',
    label: 'Pesanan',
    noun: ['pesanan', 'pesanan'],
    service: orderService,
    title: 'name',
    create: 'Buat pesanan',
    labels: { id: 'id', status: 'Status', customerName: 'Pelanggan', paymentMethod: 'Metode bayar', note: 'Catatan' },
    options: {
      status: [
        { value: 'unpaid', label: 'Belum dibayar' },
        { value: 'paid', label: 'Lunas' },
        { value: 'cancelled', label: 'Dibatalkan' },
      ],
      paymentMethod: [
        { value: 'cash', label: 'Tunai' },
        { value: 'qris', label: 'QRIS' },
        { value: 'card', label: 'Kartu' },
      ],
    },
  },
  product: {
    path: '/product',
    label: 'Produk',
    noun: ['produk', 'produk'],
    service: productService,
    title: 'name',
    create: 'Buat produk',
    labels: { id: 'id', status: 'Status', description: 'Deskripsi' },
    options: { status: [{ value: 'available', label: 'Tersedia' }, { value: 'sold_out', label: 'Habis' }] },
  },
};

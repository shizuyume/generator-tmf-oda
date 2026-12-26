/**
 * Galeri Tema — TypeScript types, from the neudela-fe/v1 spec
 * (`app.schemas`, aligned with the OAS). Optional unless the OAS / backend requires it.
 */

export interface ProductRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface Order {
  id: string;
  href?: string;
  name?: string;
  customerName?: string;
  orderDate?: string;
  paymentMethod?: 'cash' | 'qris' | 'card';
  total?: number;
  gift?: boolean;
  note?: string;
  status?: 'unpaid' | 'paid' | 'cancelled';
  product?: ProductRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Order_FVO {
  customerName: string;
  orderDate: string;
  paymentMethod: 'cash' | 'qris' | 'card';
  total: number;
  gift?: boolean;
  note?: string;
  product: ProductRef;
}

/** Update body (MVO). */
export interface Order_MVO {
  customerName?: string;
  orderDate?: string;
  paymentMethod?: 'cash' | 'qris' | 'card';
  total?: number;
  gift?: boolean;
  note?: string;
  product?: ProductRef;
}

export interface Product {
  id: string;
  href?: string;
  name?: string;
  price?: number;
  stock?: number;
  description?: string;
  status?: 'available' | 'sold_out';
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Product_FVO {
  name: string;
  price: number;
  stock: number;
  description?: string;
  status: 'available' | 'sold_out';
}

/** Update body (MVO). */
export interface Product_MVO {
  name?: string;
  price?: number;
  stock?: number;
  description?: string;
  status?: 'available' | 'sold_out';
}

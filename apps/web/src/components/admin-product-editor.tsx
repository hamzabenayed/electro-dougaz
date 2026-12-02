'use client';
import { useEffect, useState } from 'react';
import { type ApiProduct } from '../lib/api';
import { adminRequest } from '../lib/admin-api';
import { AdminProductForm } from './admin-product-form';

export function AdminProductEditor({ id }: Readonly<{ id: string }>) {
  const [product, setProduct] = useState<ApiProduct>();
  const [error, setError] = useState('');
  useEffect(() => {
    adminRequest<ApiProduct>(`/admin/products/${id}`)
      .then(setProduct)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : 'Chargement impossible.')
      );
  }, [id]);
  if (error) return <p role="alert">{error}</p>;
  return product ? (
    <AdminProductForm key={product.id} mode="edit" product={product} />
  ) : (
    <p role="status">Chargement…</p>
  );
}

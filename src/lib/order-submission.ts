import type { OrderItem } from '../types';

const hashSubmissionKey = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};

const getCartSubmissionKey = (origin: string, tableId: string, cart: OrderItem[]) => {
  const payload = cart.map((item) => ({
    id: item.id,
    productId: item.productId,
    quantity: item.quantity,
    price: item.price,
    notes: item.notes || '',
    selectedModifiers: (item.selectedModifiers || []).map((modifier) => ({
      id: modifier.id,
      linkedProductId: modifier.linkedProductId || '',
      name: modifier.name,
      price: modifier.price,
    })),
  }));
  return `${origin}:${tableId}:${JSON.stringify(payload)}`;
};

export function submissionId(origin: string, tableId: string, cart: OrderItem[]) {
  const checksum = hashSubmissionKey(getCartSubmissionKey(origin, tableId, cart));
  // Each PDV cart line has a UUID. A 32-bit hash alone can collide across unrelated orders.
  return origin === 'pdv' ? `order_${cart[0].id}_${checksum}` : `order_${checksum}`;
}

export function remainingCart(cart: OrderItem[], submitted: OrderItem[]) {
  const sent = new Set(submitted.map(item => item.id));
  return cart.filter(item => !sent.has(item.id));
}

import type { CounterSaleInput } from '../types';

export function counterAmounts(items: CounterSaleInput['items'], payments: CounterSaleInput['payments']) {
  // Same rounding boundary as the BFF: each order line and each individual payment.
  const subtotalCents = items.reduce((sum, item) => {
    const extras = (item.selectedModifiers || []).reduce((n, m) => n + Number(m.price || 0), 0);
    return sum + Math.round((Number(item.price) + extras) * item.quantity * 100);
  }, 0);
  const paidCents = payments.reduce((sum, p) => sum + Math.round(p.amount * 100), 0);
  return {
    subtotal: subtotalCents / 100,
    paid: paidCents / 100,
    remaining: Math.max(0, subtotalCents - paidCents) / 100,
    change: Math.max(0, paidCents - subtotalCents) / 100,
  };
}

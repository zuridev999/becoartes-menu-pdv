import type { CounterSaleInput } from '../types';

export function counterAmounts(items: CounterSaleInput['items'], payments: CounterSaleInput['payments'], tipPercent = 0) {
  // Same rounding boundary as the BFF: each order line and each individual payment.
  const subtotalCents = items.reduce((sum, item) => {
    const extras = (item.selectedModifiers || []).reduce((n, m) => n + Number(m.price || 0), 0);
    return sum + Math.round((Number(item.price) + extras) * item.quantity * 100);
  }, 0);
  const paidCents = payments.reduce((sum, p) => sum + Math.round(p.amount * 100), 0);
  const serviceFeeCents = Math.round(subtotalCents * tipPercent / 100);
  const totalCents = subtotalCents + serviceFeeCents;
  const cashCents = payments.reduce((sum, p) => sum + (p.method === 'cash' ? Math.round(p.amount * 100) : 0), 0);
  return {
    serviceFee: serviceFeeCents / 100,
    total: totalCents / 100,
    invalidChange: paidCents - totalCents > cashCents,
    subtotal: subtotalCents / 100,
    paid: paidCents / 100,
    remaining: Math.max(0, totalCents - paidCents) / 100,
    change: Math.max(0, paidCents - totalCents) / 100,
  };
}

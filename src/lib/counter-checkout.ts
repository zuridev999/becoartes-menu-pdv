import type { CounterSaleInput } from '../types';

type Checkout = { prior: string; pending?: CounterSaleInput };
const keyFor = (seller: string) => `pdv:counter:1:${seller}`;

export function readCheckout(seller: string): Checkout | null {
  try {
    if (!seller || !navigator.locks) return null;
    const stored = localStorage.getItem(keyFor(seller));
    if (stored === null) return { prior: '' };
    const state: Checkout = JSON.parse(stored);
    if (typeof state.prior !== 'string' || (state.pending &&
        (!state.pending.orderId || !state.pending.items.length || !state.pending.payments.length))) return null;
    return state;
  } catch {
    return null;
  }
}

// Keep the last settled reference so a second tab with a stale cart cannot issue another sale.
export async function settleCheckout(
  seller: string, snapshot: Checkout, sale: CounterSaleInput,
  submit: (data: CounterSaleInput) => Promise<boolean | 'rejected'>,
  update: (state: Checkout) => void,
) {
  const key = keyFor(seller);
  return navigator.locks.request(key, async () => {
    const current = readCheckout(seller);
    if (!current || current.prior !== snapshot.prior || current.pending?.orderId !== snapshot.pending?.orderId) {
      throw new Error('Balcão atualizado em outra aba. Feche e reabra para conferir a venda.');
    }
    const pending = current.pending || sale;
    const reserved = { prior: current.prior, pending };
    localStorage.setItem(key, JSON.stringify(reserved));
    update(reserved);
    const result = await submit(pending);
    if (result === false) return false;
    // Only a definitive validation rejection on the initial request permits editing.
    if (result === 'rejected' && current.pending) return false;
    const next = { prior: pending.orderId };
    localStorage.setItem(key, JSON.stringify(next));
    update(next);
    return result === true;
  });
}

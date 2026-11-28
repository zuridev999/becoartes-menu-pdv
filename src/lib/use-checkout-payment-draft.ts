import { useEffect, useState } from 'react';
import { resolveCheckoutAmountDigits } from './checkout-payment-draft';

export function useCheckoutPaymentDraft(balanceKey: string, remaining: number) {
  const [draft, setDraft] = useState<{ key: string; digits: string } | null>(null);
  useEffect(() => { setDraft(null); }, [balanceKey]);
  return [resolveCheckoutAmountDigits(draft, balanceKey, remaining),
    (digits: string) => setDraft({ key: balanceKey, digits })] as const;
}

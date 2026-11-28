// Never render a previous table/session/balance draft while waiting for an effect.
export function resolveCheckoutAmountDigits(draft: { key: string; digits: string } | null, balanceKey: string, remaining: number): string {
  return draft?.key === balanceKey ? draft.digits : Math.round(Math.max(0, remaining) * 100).toString();
}

import reasons from '../../server/jax/cancellation-reasons.json';

export const CANCEL_REASONS = [
  ...reasons.item.filter(reason => reason.code !== 'outro'),
  ...reasons.pdvAdditionalItem,
  ...reasons.item.filter(reason => reason.code === 'outro'),
];
export const PAYMENT_CANCEL_REASONS = reasons.payment;

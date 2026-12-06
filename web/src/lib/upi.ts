import { money } from './fare';

/**
 * UPI deep link. MetrePi never holds/transfers/processes payments — payment
 * is direct driver↔passenger. This just opens the payer's UPI app prefilled.
 * https://www.npci.org.in/what-we-do/upi/product-overview
 */
export function buildUpiLink(opts: {
  payeeVpa: string;
  payeeName?: string;
  amount: number;
  currency?: string;
  note?: string;
  transactionRef?: string;
}): string {
  const params = new URLSearchParams();
  params.set('pa', opts.payeeVpa);
  if (opts.payeeName) params.set('pn', opts.payeeName);
  params.set('am', money(Math.max(0, opts.amount)));
  params.set('cu', opts.currency ?? 'INR');
  if (opts.note) params.set('tn', opts.note.slice(0, 80));
  if (opts.transactionRef) params.set('tr', opts.transactionRef);
  return `upi://pay?${params.toString()}`;
}

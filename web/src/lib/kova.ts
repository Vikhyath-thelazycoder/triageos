// Kova, the fictional store (D-005): drawn products, scenario cast, reply templates.
export const ART: Record<string, string> = {
  head: '<path d="M34 52a26 26 0 0 1 52 0" fill="none" stroke="#1d1f24" stroke-width="7" stroke-linecap="round"/><rect x="25" y="46" width="17" height="27" rx="8" fill="#2f5bff"/><rect x="78" y="46" width="17" height="27" rx="8" fill="#2f5bff"/><rect x="29" y="50" width="6" height="19" rx="3" fill="#7d98ff"/><rect x="82" y="50" width="6" height="19" rx="3" fill="#7d98ff"/>',
  watch: '<rect x="51" y="10" width="18" height="70" rx="6" fill="#1d1f24"/><circle cx="60" cy="45" r="20" fill="#e9ecf2" stroke="#1d1f24" stroke-width="5"/><path d="M60 45V33M60 45l8 5" stroke="#ff4d2e" stroke-width="3" stroke-linecap="round"/>',
  spk: '<rect x="38" y="14" width="44" height="64" rx="12" fill="#1d1f24"/><circle cx="60" cy="56" r="13" fill="#3a3d45"/><circle cx="60" cy="56" r="6" fill="#16181c"/><circle cx="60" cy="30" r="6" fill="#3a3d45"/>',
  case: '<rect x="42" y="10" width="36" height="70" rx="9" fill="#5b8cff"/><rect x="47" y="16" width="14" height="14" rx="4" fill="#2e4fae"/><circle cx="51" cy="20" r="2.4" fill="#0f1a3a"/><circle cx="57" cy="26" r="2.4" fill="#0f1a3a"/>',
  bag: '<path d="M46 26c0-12 28-12 28 0" fill="none" stroke="#7a5b2e" stroke-width="5"/><rect x="34" y="24" width="52" height="56" rx="14" fill="#c98b3b"/><rect x="42" y="50" width="36" height="22" rx="7" fill="#a86f27"/><rect x="56" y="46" width="8" height="8" rx="2" fill="#7a5b2e"/>',
  lamp: '<rect x="40" y="74" width="40" height="7" rx="3.5" fill="#1d1f24"/><path d="M60 74 52 44l20-16" fill="none" stroke="#1d1f24" stroke-width="4" stroke-linecap="round"/><path d="M62 22l24 4-8 18z" fill="#f5b700"/><path d="M78 44l6 6" stroke="#ffd96a" stroke-width="3" stroke-linecap="round"/>',
};
const TINT: Record<string, string> = { head: '#e8edff', watch: '#f1f1ee', spk: '#eef0f3', case: '#e9f0ff', bag: '#f8efe2', lamp: '#fff6db' };
export const art = (k: string) => `<svg viewBox="0 0 120 90" aria-hidden="true"><rect width="120" height="90" fill="${TINT[k]}"/><ellipse cx="60" cy="84" rx="30" ry="4" fill="#000" opacity=".08"/>${ART[k]}</svg>`;

export interface Product { id: string; k: string; n: string; p: number; was?: number; sw: string[] }
export const PRODUCTS: Product[] = [
  { id: 'aero-anc', k: 'head', n: 'Aero ANC headphones', p: 2499, was: 3299, sw: ['#2f5bff', '#111214', '#e7e2d8'] },
  { id: 'pulse-watch', k: 'watch', n: 'Pulse smartwatch', p: 3999, sw: ['#111214', '#c9ccd3'] },
  { id: 'cube-speaker', k: 'spk', n: 'Cube mini speaker', p: 1799, was: 2199, sw: ['#111214', '#ff4d2e'] },
  { id: 'shell-case', k: 'case', n: 'Shell phone case', p: 499, sw: ['#5b8cff', '#111214'] },
  { id: 'trail-backpack', k: 'bag', n: 'Trail day backpack', p: 1899, sw: ['#c98b3b', '#2e3a2f'] },
  { id: 'arc-lamp', k: 'lamp', n: 'Arc desk lamp', p: 1299, sw: ['#f5b700', '#111214'] },
];
export const product = (id: string) => PRODUCTS.find((p) => p.id === id) || PRODUCTS[0];

// Mirrors server/lib/scenarios.js: who the ghost customer is and what they bought.
export const CAST: Record<string, { customer: string; product: string; order: string; status: string }> = {
  hero: { customer: 'Riya Sharma', product: 'aero-anc', order: 'KV-20931', status: 'Arriving Saturday' },
  hacked: { customer: 'Arjun Mehta', product: 'pulse-watch', order: 'KV-20977', status: 'Placed today' },
  'late-delivery': { customer: 'Kavya Iyer', product: 'cube-speaker', order: 'KV-20412', status: 'Was due Monday · in transit' },
  'wrong-item': { customer: 'Rahul Nair', product: 'shell-case', order: 'KV-20588', status: 'Delivered yesterday' },
  'refund-pending': { customer: 'Sneha Rao', product: 'trail-backpack', order: 'KV-19950', status: 'Returned · refund pending' },
  feedback: { customer: 'Dev Patel', product: 'arc-lamp', order: 'KV-20701', status: 'Delivered' },
};

// Desk suggestions per category: [first reply, follow-up]
export const REPLIES: Record<string, string[]> = {
  payment: ['Sorry about that. I can see two debits for one order. I am refunding the extra one now.', 'Anything else I can help with?'],
  security: ['I have locked your account and cancelled the order. Please reset your password from the link we just sent.', 'Yes, the order is cancelled and no money was taken.'],
  refund: ['Sorry for the wait. I can see the return reached our warehouse; releasing your refund now.', 'Anything else I can help with?'],
  delivery: ['Sorry for the delay. The courier missed a scan; it is out for delivery and will reach you by Saturday.', 'I have waived the delivery fee for the trouble.'],
  product: ['Sorry! A pickup for the wrong item is booked and the right one ships today.', 'Pickup is tomorrow between 10 am and 2 pm.'],
  feedback: ['Thank you! I have shared this with our product team.', 'We will tell you when gift wrap is live.'],
};

/** Amount to refund: the duplicate debit (half of "₹4,998 for one") or the stated amount. */
export function refundAmount(text: string): number | null {
  const nums = [...text.matchAll(/(?:₹|rs\.?|inr)\s?([\d,]+)/gi)].map((m) => Number(m[1].replace(/,/g, ''))).filter((n) => n > 0);
  if (!nums.length) return null;
  const amt = Math.max(...nums);
  return /twice|double|two times/i.test(text) ? Math.round(amt / 2) : amt;
}

export const TITLE: Record<string, string> = {
  payment: 'Charged twice', security: 'Account takeover', refund: 'Refund not received',
  delivery: 'Late delivery', product: 'Wrong item', feedback: 'Feature idea',
};

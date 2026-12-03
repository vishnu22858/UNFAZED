export function formatPaiseForInput(paise) {
  if (!Number.isSafeInteger(paise) || paise < 0) return '';
  const rupees = Math.floor(paise / 100);
  const cents = paise % 100;
  if (cents === 0) return String(rupees);
  return `${rupees}.${String(cents).padStart(2, '0').replace(/0$/, '')}`;
}

export function parseInrInputToPaise(value) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{0,2})?$/.test(value)) return null;
  const [rupees, fraction = ''] = value.split('.');
  const paise = Number(rupees) * 100 + Number((fraction + '00').slice(0, 2));
  return Number.isSafeInteger(paise) ? paise : null;
}

export function formatInrFromPaise(paise, currency = 'INR') {
  if (!Number.isSafeInteger(paise)) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
}

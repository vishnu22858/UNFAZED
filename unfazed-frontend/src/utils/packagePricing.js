import { formatPaiseForInput, parseInrInputToPaise } from './money.js';

export function packagePriceInputFromPaise(paise) {
  return paise == null || paise === 0 ? '' : formatPaiseForInput(paise);
}

export function buildPackagePayload(packages) {
  return packages.filter((item) => item.active).map((item) => {
    const totalPricePaise = parseInrInputToPaise(item.totalPriceInr);
    if (totalPricePaise == null || totalPricePaise < 100) {
      throw new Error('Enter a valid INR package price with up to two decimal places and a minimum of ₹1.');
    }

    return {
      sessionsCount: item.sessionsCount,
      name: item.name,
      totalPricePaise,
      validityDays: Number(item.validityDays),
      active: item.active,
    };
  });
}

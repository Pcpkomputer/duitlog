const MULTIPLIERS = {
  k: 1_000,
  rb: 1_000,
  ribu: 1_000,
  jt: 1_000_000,
  juta: 1_000_000,
  m: 1_000_000,
};

const AMOUNT_PATTERN =
  /(?:(?:rp|idr)\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(k|rb|ribu|jt|juta|m)?\b/i;

const END_AMOUNT_REGEX = new RegExp(`^(.*?)\\s+${AMOUNT_PATTERN.source}$`, 'i');
const START_AMOUNT_REGEX = new RegExp(`^${AMOUNT_PATTERN.source}\\s+(.+)$`, 'i');

const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

/**
 * Format an integer amount in IDR (e.g. 20000 -> "Rp 20.000").
 * @param {number} amountIdr
 */
export function formatIdr(amountIdr) {
  return idrFormatter.format(amountIdr).replace(/\u00a0/g, ' ');
}

/**
 * Parse a numeric string + optional suffix into an integer IDR value.
 * Returns null if the token does not look like a valid IDR expense amount.
 */
function parseAmountToken(rawNumber, rawSuffix, hasCurrencyPrefix) {
  const suffix = rawSuffix ? rawSuffix.toLowerCase() : '';
  const multiplier = MULTIPLIERS[suffix] ?? 1;

  // Distinguish thousand separators ("25.000" or "25,000") from decimals ("20.5k" or "1,5jt").
  const isThousandGrouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(rawNumber);
  let numericValue;

  if (isThousandGrouped && multiplier === 1) {
    numericValue = Number(rawNumber.replace(/[.,]/g, ''));
  } else if (isThousandGrouped && multiplier > 1) {
    numericValue = Number(rawNumber.replace(/[.,]/g, ''));
  } else {
    numericValue = Number(rawNumber.replace(',', '.'));
  }

  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return null;
  }

  const amountIdr = Math.round(numericValue * multiplier);

  // Guard against false positives like "jam 10" or "lantai 2" when there's no suffix or currency prefix.
  if (!suffix && !hasCurrencyPrefix && amountIdr < 500) {
    return null;
  }

  return amountIdr;
}

function cleanItemText(text) {
  return text
    .replace(/^[-–—•*:\s]+/, '')
    .replace(/[-–—•:\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse a single line of text into { item, amountIdr } or null.
 * Supports both "<item> <amount>" (e.g. "nasi padang 20k") and "<amount> <item>".
 * @param {string} line
 */
export function parseExpenseLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('!') || trimmed.startsWith('/')) {
    return null;
  }

  const endMatch = trimmed.match(END_AMOUNT_REGEX);
  if (endMatch) {
    const [, rawItem, rawNumber, rawSuffix] = endMatch;
    const hasCurrencyPrefix = /(?:^|\s)(?:rp|idr)\.?\s*\d/i.test(trimmed);
    const amountIdr = parseAmountToken(rawNumber, rawSuffix, hasCurrencyPrefix);
    const item = cleanItemText(rawItem);
    if (amountIdr && item) {
      return { item, amountIdr };
    }
  }

  const startMatch = trimmed.match(START_AMOUNT_REGEX);
  if (startMatch) {
    const [, rawNumber, rawSuffix, rawItem] = startMatch;
    const hasCurrencyPrefix = /^(?:rp|idr)\.?\s*\d/i.test(trimmed);
    const amountIdr = parseAmountToken(rawNumber, rawSuffix, hasCurrencyPrefix);
    const item = cleanItemText(rawItem);
    if (amountIdr && item) {
      return { item, amountIdr };
    }
  }

  return null;
}

/**
 * Parse a potentially multi-line message into an array of { item, amountIdr }.
 * @param {string} text
 */
export function parseExpenses(text) {
  if (!text || typeof text !== 'string') {
    return [];
  }

  return text
    .split(/\r?\n/)
    .map(parseExpenseLine)
    .filter(Boolean);
}

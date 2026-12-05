// French number words, so the speech synthesis never has to read digits.

const SMALL = [
  "zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf",
  "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize",
];
const TENS = { 2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante", 6: "soixante" };

function below20(n) {
  return n <= 16 ? SMALL[n] : `dix-${SMALL[n - 10]}`;
}

/** 0 to 99 in French words ("vingt et un", "quatre-vingt-dix"); anything else stays as digits. */
export function numberWords(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 0 || n > 99) return String(value);
  if (n < 20) return below20(n);
  if (n < 70) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    if (u === 0) return TENS[t];
    return u === 1 ? `${TENS[t]} et un` : `${TENS[t]}-${SMALL[u]}`;
  }
  if (n < 80) return n === 71 ? "soixante et onze" : `soixante-${below20(n - 60)}`;
  if (n === 80) return "quatre-vingts";
  return `quatre-vingt-${below20(n - 80)}`;
}

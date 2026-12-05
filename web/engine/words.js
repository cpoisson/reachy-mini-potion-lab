// Number words, so the speech synthesis never has to read digits. The words come from the
// language pack (content/<lang>/pack.json, `numbers`: the word for 0, then 1, 2...).

/** `value` in words, `words[value]`; a number outside the list stays as digits. */
export function numberWords(value, words = []) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && typeof words[n] === "string" ? words[n] : String(value);
}

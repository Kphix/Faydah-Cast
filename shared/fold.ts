/**
 * Reduces text to what matters when searching, so "quran" finds "Qur'an" and Arabic is found with or
 * without its vowel marks. Accents, capitals, apostrophes and letter variants go, and other punctuation
 * becomes a space.
 */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}\u0640'’‘`´ʼʻʾʿ]/gu, "") // Marks, the Arabic stretching line and every kind of apostrophe.
    .replace(/ٱ/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The words someone typed, ready to compare. A long sentence is cut, because every word has to match. */
export const searchWords = (query: string): string[] => [...new Set(fold(query).split(" "))].filter(Boolean).slice(0, 8);

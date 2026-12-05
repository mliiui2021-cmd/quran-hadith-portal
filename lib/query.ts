// Both search backends (Tafheem's keyword search and the Jami corpus)
// are indexed in English. This turns whatever the visitor typed into
// English search words:
//  - Urdu/Arabic script is machine-translated (added after an Urdu
//    question about ihsan retrieved Noah's-ark passages instead);
//  - Roman Urdu is converted with the dictionary in lib/translate.ts
//    (the free translators cannot read it);
//  - anything else is searched as typed.

import { questionToEnglish, looksRomanUrdu, romanUrduToEnglish } from "./translate";

export interface SearchQuestion {
  text: string; // what to search
  kind: "english" | "script" | "roman";
  translateFailed: boolean;
}

export function isScriptQuestion(q: string): boolean {
  const latinWords = (q.match(/[a-zA-Z]{2,}/g) ?? []).length;
  return /[؀-ۿ]/.test(q) && latinWords < 3;
}

export async function toSearchQuestion(q: string): Promise<SearchQuestion> {
  if (isScriptQuestion(q)) {
    try {
      const en = (await questionToEnglish(q)).trim();
      if (en.length >= 2) return { text: en, kind: "script", translateFailed: false };
    } catch {
      // fall through: search with the raw words rather than failing
    }
    return { text: q, kind: "script", translateFailed: true };
  }
  if (looksRomanUrdu(q)) {
    return { text: romanUrduToEnglish(q) ?? q, kind: "roman", translateFailed: false };
  }
  return { text: q, kind: "english", translateFailed: false };
}

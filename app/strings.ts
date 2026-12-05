// Interface text in English and Urdu. The passages themselves (Arabic,
// English, Urdu) are never translated here; only the website around them.

export type UiLang = "en" | "ur";

export const STRINGS = {
  en: {
    switchTo: "اردو",
    switchToLang: "ur" as UiLang,
    switchLabel: "اردو میں دیکھیں (view in Urdu)",
    about: "About",
    tabs: { ask: "Ask", quran: "Qur'an", hadith: "Hadith" },

    askLabel: "Ask a question in English, Urdu, Roman Urdu or Arabic",
    askPlaceholder: "Your question",
    ask: "Ask",
    searching: "Searching",
    writingShort: "Writing",
    showTexts: "Show texts",
    answerIn: "Answer in",
    tryThese: "Try one of these",
    promise:
      "Answers come only from Tafheem-ul-Quran by Sayyid Abul A'la Maududi and the 16,546 ahadith of Al-Jami' al-Kamil. Every point links to the passage it comes from, shown in full below the answer.",
    stage: "Searching Tafheem-ul-Quran and Al-Jami' al-Kamil…",
    answer: "Answer",
    fromPassages: "from the passages below",
    writingDots: "Writing…",
    writingAnswer: "Reading the passages and writing the answer…",
    answerFoot: "AI summary of the passages below only. Tap a reference to read its passage.",
    jumpTo: "Jump to",
    fromQuran: "From the Qur'an",
    fromHadith: "From the Hadith",
    ayahCount: (n: number) => `${n} ${n === 1 ? "ayah" : "ayahs"}, Tafheem-ul-Quran`,
    hadithCount: (n: number) => `${n} ${n === 1 ? "hadith" : "ahadith"}, Al-Jami' al-Kamil`,

    quranLabel: "Open an ayah, or search Tafheem-ul-Quran by topic",
    quranPlaceholder: "2:255 or patience",
    open: "Open",
    search: "Search",
    loading: "Loading",
    quranHint: "Each ayah comes with Maududi's translation. Tap a gold note number to read his note. Up to 5 ayahs at a time.",
    startWith: "Start with",
    quranPicks: ["Ayat al-Kursi", "Surah Al-Asr", "Luqman's advice", "Patience and prayer"],
    hadithPicks: ["The most beloved deeds", "The first hadith", "A range of six"],

    byNumber: "By number",
    byBook: "By book and chapter",
    openAhadith: "Open ahadith",
    numsLabel: "Hadith numbers in Al-Jami' al-Kamil",
    numsPlaceholder: "1775, or 1, 25, 100, or 100-105",
    numsHint: "One number, a list with commas, or a range. Up to 50 at a time.",
    book: "Book",
    chapter: "Chapter",
    loadingBooks: "Loading the 66 books…",
    loadingChapters: "Loading chapters…",
    readChapter: "Read this chapter",

    copy: "Copy",
    copied: "Copied",
    share: "Share",
    linkCopied: "Link copied",
    note: "Note",
    surah: "Surah",
    hadith: "Hadith",
    comparative: "Comparative translation",
    urTafheemLabel: "Urdu: Maududi's original Tafheem-ul-Quran",
    urHadithLabel: "Urdu: AI translation, not checked by a scholar. For understanding only.",
    urNotLoaded: "The Urdu text did not load for this ayah. Ask again to retry.",
    translating: "Translating into Urdu…",
    urFailed: "The Urdu translation did not load.",
    tryAgain: "Try again",

    errSearch: "The search could not be completed. Check your connection and ask again.",
    errTafheem: "Tafheem-ul-Quran did not answer. Try again in a moment.",
    noAyahRef: "No ayah has that reference. Check the surah and ayah numbers (at most 5 ayahs).",
    noAyahTopic: "No ayahs matched. Try a simpler word, such as patience, prayer or charity.",
    errHadith: "The ahadith could not be loaded. Try again in a moment.",
    noHadith: "No ahadith have those numbers. The collection runs from 1 to 16546.",
    notFound: (list: string) => `Not found: ${list}. The collection runs from 1 to 16546.`,
    errChapter: "The chapter could not be loaded. Try again in a moment.",
    emptyChapter: "This chapter has no ahadith to show.",

    credits: "Qur'an translation and notes: Tafheem-ul-Quran by Sayyid Abul A'la Maududi, from tafheemulquran.net. Ahadith: Al-Jāmiʿ al-Kāmil by Shaykh Ḍiyāʾ al-Raḥmān al-Aʿẓamī, English by Sadman Zarif Talha, from jami-al-kamil.com.",
    aiNote: "Answers are AI summaries of the passages shown; read the passages themselves.",
    aboutTitle: "About this website",
    back: "Back",
  },
  ur: {
    switchTo: "English",
    switchToLang: "en" as UiLang,
    switchLabel: "View in English (انگریزی میں دیکھیں)",
    about: "تعارف",
    tabs: { ask: "سوال", quran: "قرآن", hadith: "حدیث" },

    askLabel: "انگریزی، اردو، رومن اردو یا عربی میں سوال پوچھیں",
    askPlaceholder: "اپنا سوال لکھیں",
    ask: "پوچھیں",
    searching: "تلاش جاری",
    writingShort: "جواب",
    showTexts: "متن دکھائیں",
    answerIn: "جواب کی زبان",
    tryThese: "ان میں سے کوئی سوال آزمائیں",
    promise:
      "جوابات صرف سید ابوالاعلیٰ مودودیؒ کی تفہیم القرآن اور الجامع الکامل کی 16,546 احادیث سے دیے جاتے ہیں۔ ہر بات اپنے حوالے سے منسلک ہوتی ہے، اور مکمل حوالہ جواب کے نیچے دیا جاتا ہے۔",
    stage: "تفہیم القرآن اور الجامع الکامل میں تلاش ہو رہی ہے…",
    answer: "جواب",
    fromPassages: "نیچے دیے گئے حوالوں سے",
    writingDots: "لکھا جا رہا ہے…",
    writingAnswer: "حوالے پڑھ کر جواب لکھا جا رہا ہے…",
    answerFoot: "یہ صرف نیچے دیے گئے حوالوں کا اے آئی خلاصہ ہے۔ حوالہ پڑھنے کے لیے اس پر ٹیپ کریں۔",
    jumpTo: "یہاں جائیں",
    fromQuran: "قرآن سے",
    fromHadith: "حدیث سے",
    ayahCount: (n: number) => `${n} آیات، تفہیم القرآن`,
    hadithCount: (n: number) => `${n} احادیث، الجامع الکامل`,

    quranLabel: "کوئی آیت کھولیں، یا تفہیم القرآن میں موضوع تلاش کریں",
    quranPlaceholder: "2:255 یا صبر",
    open: "کھولیں",
    search: "تلاش",
    loading: "لوڈ ہو رہا ہے",
    quranHint: "ہر آیت کے ساتھ مولانا مودودیؒ کا ترجمہ ہے۔ ان کا حاشیہ پڑھنے کے لیے سنہری نمبر پر ٹیپ کریں۔ ایک وقت میں زیادہ سے زیادہ 5 آیات۔",
    startWith: "یہاں سے شروع کریں",
    quranPicks: ["آیت الکرسی", "سورۃ العصر", "حضرت لقمانؑ کی نصیحت", "صبر اور نماز"],
    hadithPicks: ["سب سے پسندیدہ اعمال", "پہلی حدیث", "چھ احادیث"],

    byNumber: "نمبر سے",
    byBook: "کتاب اور باب سے",
    openAhadith: "احادیث کھولیں",
    numsLabel: "الجامع الکامل میں حدیث نمبر",
    numsPlaceholder: "1775، یا 1, 25, 100، یا 100-105",
    numsHint: "ایک نمبر، کاما سے الگ کئی نمبر، یا ایک سلسلہ۔ ایک وقت میں زیادہ سے زیادہ 50۔",
    book: "کتاب",
    chapter: "باب",
    loadingBooks: "66 کتابیں لوڈ ہو رہی ہیں…",
    loadingChapters: "ابواب لوڈ ہو رہے ہیں…",
    readChapter: "یہ باب پڑھیں",

    copy: "کاپی",
    copied: "کاپی ہو گیا",
    share: "شیئر",
    linkCopied: "لنک کاپی ہو گیا",
    note: "حاشیہ",
    surah: "سورۃ",
    hadith: "حدیث",
    comparative: "تقابلی ترجمہ",
    urTafheemLabel: "اردو: مولانا مودودیؒ کی اصل تفہیم القرآن",
    urHadithLabel: "اردو: اے آئی ترجمہ، کسی عالم کا تصدیق شدہ نہیں۔ صرف سمجھنے کے لیے۔",
    urNotLoaded: "اس آیت کا اردو متن لوڈ نہیں ہوا۔ دوبارہ کوشش کریں۔",
    translating: "اردو ترجمہ ہو رہا ہے…",
    urFailed: "اردو ترجمہ لوڈ نہیں ہوا۔",
    tryAgain: "دوبارہ کوشش کریں",

    errSearch: "تلاش مکمل نہیں ہو سکی۔ اپنا انٹرنیٹ کنکشن دیکھیں اور دوبارہ پوچھیں۔",
    errTafheem: "تفہیم القرآن سے جواب نہیں آیا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔",
    noAyahRef: "اس حوالے کی کوئی آیت نہیں ملی۔ سورۃ اور آیت نمبر دیکھیں (زیادہ سے زیادہ 5 آیات)۔",
    noAyahTopic: "کوئی آیت نہیں ملی۔ کوئی آسان لفظ آزمائیں، جیسے patience، prayer یا charity۔",
    errHadith: "احادیث لوڈ نہیں ہو سکیں۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔",
    noHadith: "ان نمبروں کی کوئی حدیث نہیں۔ مجموعہ 1 سے 16546 تک ہے۔",
    notFound: (list: string) => `نہیں ملیں: ${list}۔ مجموعہ 1 سے 16546 تک ہے۔`,
    errChapter: "باب لوڈ نہیں ہو سکا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔",
    emptyChapter: "اس باب میں دکھانے کے لیے کوئی حدیث نہیں۔",

    credits: "قرآن کا ترجمہ اور حواشی: سید ابوالاعلیٰ مودودیؒ کی تفہیم القرآن، بشکریہ tafheemulquran.net۔ احادیث: شیخ ضیاء الرحمٰن اعظمیؒ کی الجامع الکامل، انگریزی ترجمہ صدمان زریف طلحہ، بشکریہ jami-al-kamil.com۔",
    aiNote: "جوابات دکھائے گئے حوالوں کے اے آئی خلاصے ہیں؛ اصل حوالے خود پڑھیں۔",
    aboutTitle: "اس ویب سائٹ کا تعارف",
    back: "واپس",
  },
};

export type Strings = (typeof STRINGS)["en"];

// Shown at the bottom of every page, in both languages, whatever the
// interface language.
export const HADITH_URDU_WARNING = {
  en: "Warning: the Urdu translation of the ahadith is generated by AI (machine translation). It has not been checked by a scholar and may contain mistakes. Use it only to help understanding, and rely on the Arabic and English texts.",
  ur: "انتباہ: احادیث کا اردو ترجمہ اے آئی (مشینی ترجمہ) سے تیار کیا گیا ہے۔ کسی عالم نے اس کی تصدیق نہیں کی اور اس میں غلطیاں ہو سکتی ہیں۔ اسے صرف سمجھنے میں مدد کے لیے استعمال کریں، اور عربی و انگریزی متن پر اعتماد کریں۔",
};

export const ABOUT = {
  en: {
    intro:
      "Quran & Hadith Portal is a free website that brings two trusted sources together: Tafheem-ul-Quran by Sayyid Abul A'la Maududi, and Al-Jami' al-Kamil, the 16,546 authentic ahadith compiled by Shaykh Ziya-ur-Rahman Azmi.",
    items: [
      ["Ask", "Ask a question in English, Urdu, Roman Urdu or Arabic. The relevant ayahs and ahadith are found in both sources, and an answer is written from those passages only, with every point linked to its passage."],
      ["Qur'an", "Open any ayah by its reference (such as 2:255), or search Tafheem-ul-Quran by topic, with Maududi's explanatory notes."],
      ["Hadith", "Open ahadith by number, or read them book by book and chapter by chapter."],
    ] as [string, string][],
    languages:
      "Passages can be shown in Arabic, English and Urdu in any combination, and answers can be written in English, Urdu or Arabic. This website itself can be used in English or Urdu.",
    honesty:
      "The Urdu of the Qur'an is Maududi's original Tafheem-ul-Quran. The Urdu of the ahadith is an AI machine translation, for understanding only. Answers are AI summaries of the passages shown. Always read the passages themselves, and ask a scholar for rulings.",
  },
  ur: {
    intro:
      "قرآن و حدیث پورٹل ایک مفت ویب سائٹ ہے جو دو معتبر ذرائع کو یکجا کرتی ہے: سید ابوالاعلیٰ مودودیؒ کی تفہیم القرآن، اور شیخ ضیاء الرحمٰن اعظمیؒ کی مرتب کردہ 16,546 صحیح احادیث کا مجموعہ الجامع الکامل۔",
    items: [
      ["سوال", "انگریزی، اردو، رومن اردو یا عربی میں سوال پوچھیں۔ دونوں ذرائع سے متعلقہ آیات اور احادیث تلاش کی جاتی ہیں، اور صرف انہی حوالوں سے جواب لکھا جاتا ہے، ہر بات اپنے حوالے سے منسلک ہوتی ہے۔"],
      ["قرآن", "کوئی بھی آیت اس کے حوالے سے کھولیں (مثلاً 2:255)، یا تفہیم القرآن میں موضوع کے اعتبار سے تلاش کریں، مولانا مودودیؒ کے تشریحی حواشی کے ساتھ۔"],
      ["حدیث", "احادیث نمبر سے کھولیں، یا کتاب اور باب کے اعتبار سے پڑھیں۔"],
    ] as [string, string][],
    languages:
      "متن عربی، انگریزی اور اردو میں کسی بھی امتزاج میں دکھایا جا سکتا ہے، اور جواب انگریزی، اردو یا عربی میں لکھا جا سکتا ہے۔ یہ ویب سائٹ خود انگریزی یا اردو میں استعمال کی جا سکتی ہے۔",
    honesty:
      "قرآن کی اردو مولانا مودودیؒ کی اصل تفہیم القرآن ہے۔ احادیث کا اردو ترجمہ اے آئی (مشینی) ترجمہ ہے، صرف سمجھنے کے لیے۔ جوابات دکھائے گئے حوالوں کے اے آئی خلاصے ہیں۔ ہمیشہ اصل حوالے خود پڑھیں، اور شرعی احکام کے لیے کسی عالم سے رجوع کریں۔",
  },
};

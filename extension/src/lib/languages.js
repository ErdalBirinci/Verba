export const AUTO_LANGUAGE = {
  code: "auto",
  mm: "Autodetect",
  name: "Detect language",
  native: "Auto",
};

/**
 * code: BCP-47 tag used by Chrome's on-device Translator API
 * mm:   language pair code used by the MyMemory API
 */
export const LANGUAGES = [
  { code: "en", mm: "en", name: "English", native: "English" },
  { code: "tr", mm: "tr", name: "Turkish", native: "Türkçe" },
  { code: "de", mm: "de", name: "German", native: "Deutsch" },
  { code: "fr", mm: "fr", name: "French", native: "Français" },
  { code: "es", mm: "es", name: "Spanish", native: "Español" },
  { code: "it", mm: "it", name: "Italian", native: "Italiano" },
  { code: "pt", mm: "pt", name: "Portuguese", native: "Português" },
  { code: "nl", mm: "nl", name: "Dutch", native: "Nederlands" },
  { code: "sv", mm: "sv", name: "Swedish", native: "Svenska" },
  { code: "no", mm: "no", name: "Norwegian", native: "Norsk" },
  { code: "da", mm: "da", name: "Danish", native: "Dansk" },
  { code: "fi", mm: "fi", name: "Finnish", native: "Suomi" },
  { code: "is", mm: "is", name: "Icelandic", native: "Íslenska" },
  { code: "pl", mm: "pl", name: "Polish", native: "Polski" },
  { code: "cs", mm: "cs", name: "Czech", native: "Čeština" },
  { code: "sk", mm: "sk", name: "Slovak", native: "Slovenčina" },
  { code: "hu", mm: "hu", name: "Hungarian", native: "Magyar" },
  { code: "ro", mm: "ro", name: "Romanian", native: "Română" },
  { code: "bg", mm: "bg", name: "Bulgarian", native: "Български" },
  { code: "el", mm: "el", name: "Greek", native: "Ελληνικά" },
  { code: "ru", mm: "ru", name: "Russian", native: "Русский" },
  { code: "uk", mm: "uk", name: "Ukrainian", native: "Українська" },
  { code: "sr", mm: "sr", name: "Serbian", native: "Српски" },
  { code: "hr", mm: "hr", name: "Croatian", native: "Hrvatski" },
  { code: "bs", mm: "bs", name: "Bosnian", native: "Bosanski" },
  { code: "sl", mm: "sl", name: "Slovenian", native: "Slovenščina" },
  { code: "mk", mm: "mk", name: "Macedonian", native: "Македонски" },
  { code: "sq", mm: "sq", name: "Albanian", native: "Shqip" },
  { code: "be", mm: "be", name: "Belarusian", native: "Беларуская" },
  { code: "lt", mm: "lt", name: "Lithuanian", native: "Lietuvių" },
  { code: "lv", mm: "lv", name: "Latvian", native: "Latviešu" },
  { code: "et", mm: "et", name: "Estonian", native: "Eesti" },
  { code: "az", mm: "az", name: "Azerbaijani", native: "Azərbaycanca" },
  { code: "kk", mm: "kk", name: "Kazakh", native: "Қазақша" },
  { code: "uz", mm: "uz", name: "Uzbek", native: "Oʻzbekcha" },
  { code: "ar", mm: "ar", name: "Arabic", native: "العربية" },
  { code: "fa", mm: "fa", name: "Persian", native: "فارسی" },
  { code: "he", mm: "he", name: "Hebrew", native: "עברית" },
  { code: "ur", mm: "ur", name: "Urdu", native: "اردو" },
  { code: "hi", mm: "hi", name: "Hindi", native: "हिन्दी" },
  { code: "bn", mm: "bn", name: "Bengali", native: "বাংলা" },
  { code: "ta", mm: "ta", name: "Tamil", native: "தமிழ்" },
  { code: "te", mm: "te", name: "Telugu", native: "తెలుగు" },
  { code: "ml", mm: "ml", name: "Malayalam", native: "മലയാളം" },
  { code: "ne", mm: "ne", name: "Nepali", native: "नेपाली" },
  { code: "si", mm: "si", name: "Sinhala", native: "සිංහල" },
  { code: "th", mm: "th", name: "Thai", native: "ไทย" },
  { code: "vi", mm: "vi", name: "Vietnamese", native: "Tiếng Việt" },
  { code: "id", mm: "id", name: "Indonesian", native: "Bahasa Indonesia" },
  { code: "ms", mm: "ms", name: "Malay", native: "Bahasa Melayu" },
  { code: "tl", mm: "tl", name: "Filipino", native: "Filipino" },
  { code: "sw", mm: "sw", name: "Swahili", native: "Kiswahili" },
  { code: "af", mm: "af", name: "Afrikaans", native: "Afrikaans" },
  { code: "ja", mm: "ja", name: "Japanese", native: "日本語" },
  { code: "ko", mm: "ko", name: "Korean", native: "한국어" },
  { code: "zh-CN", mm: "zh-CN", name: "Chinese (Simplified)", native: "简体中文" },
  { code: "zh-TW", mm: "zh-TW", name: "Chinese (Traditional)", native: "繁體中文" },
  { code: "ca", mm: "ca", name: "Catalan", native: "Català" },
  { code: "eu", mm: "eu", name: "Basque", native: "Euskara" },
  { code: "gl", mm: "gl", name: "Galician", native: "Galego" },
  { code: "cy", mm: "cy", name: "Welsh", native: "Cymraeg" },
  { code: "ga", mm: "ga", name: "Irish", native: "Gaeilge" },
  { code: "mt", mm: "mt", name: "Maltese", native: "Malti" },
  { code: "ka", mm: "ka", name: "Georgian", native: "ქართული" },
  { code: "hy", mm: "hy", name: "Armenian", native: "Հայերեն" },
  { code: "km", mm: "km", name: "Khmer", native: "ខ្មែរ" },
  { code: "lo", mm: "lo", name: "Lao", native: "ລາວ" },
  { code: "my", mm: "my", name: "Burmese", native: "မြန်မာ" },
];

const RTL_CODES = new Set(["ar", "fa", "he", "ur"]);

export function languageByCode(code) {
  if (!code || code === "auto") return AUTO_LANGUAGE;
  const base = String(code).split("-")[0].toLowerCase();
  return (
    LANGUAGES.find((language) => language.code.toLowerCase() === String(code).toLowerCase()) ??
    LANGUAGES.find((language) => language.code.toLowerCase() === base) ??
    null
  );
}

export function languageLabel(code) {
  return languageByCode(code)?.name ?? code ?? "Auto";
}

export function isRtl(code) {
  const base = String(code || "").split("-")[0].toLowerCase();
  return RTL_CODES.has(base);
}

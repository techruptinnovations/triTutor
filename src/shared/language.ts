const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  hi: "Hindi",
  de: "German",
  pt: "Portuguese",
  ar: "Arabic",
  zh: "Chinese",
  ja: "Japanese",
  ko: "Korean"
};

/** Converts an ISO language code (e.g. "en", "hi") into a clear display name. */
export function formatLanguageLabel(code?: string | null): string {
  const normalized = (code || "en").trim().toLowerCase().split(/[-_]/)[0];
  return LANGUAGE_NAMES[normalized] || code?.trim() || "English";
}

/** Strict system instruction locking all tutor speech and board text to the selected language. */
export function buildLanguageLockDirective(code?: string | null): string {
  const langCode = (code || "en").trim() || "en";
  const label = formatLanguageLabel(langCode);
  return `STRICT LANGUAGE LOCK: Always teach, speak, and write exclusively in ${label} (code: "${langCode}"). Even if the student speaks, writes, or asks a question in another language, you may understand what they mean, but you MUST ALWAYS reply strictly in ${label}. Never switch languages.`;
}

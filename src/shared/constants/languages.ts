const LANGUAGE_NAMES: Record<string, string> = {
    en: "English",
    es: "Spanish",
    fr: "French",
    de: "German",
    it: "Italian",
    pt: "Portuguese",
    ru: "Russian",
    ja: "Japanese",
    ko: "Korean",
    zh: "Chinese",
    "zh-CN": "Chinese (Simplified)",
    "zh-TW": "Chinese (Traditional)",
    ar: "Arabic",
    hi: "Hindi",
    nl: "Dutch",
    pl: "Polish",
    tr: "Turkish",
    vi: "Vietnamese",
    th: "Thai",
    sv: "Swedish",
    da: "Danish",
    no: "Norwegian",
    fi: "Finnish",
    cs: "Czech",
    el: "Greek",
    he: "Hebrew",
    hu: "Hungarian",
    id: "Indonesian",
    ms: "Malay",
    ro: "Romanian",
    sk: "Slovak",
    uk: "Ukrainian",
    bg: "Bulgarian",
    hr: "Croatian",
    sr: "Serbian",
    sl: "Slovenian",
    et: "Estonian",
    lv: "Latvian",
    lt: "Lithuanian",
    fa: "Persian",
    bn: "Bengali",
    ta: "Tamil",
    te: "Telugu",
    mr: "Marathi",
    gu: "Gujarati",
    kn: "Kannada",
    ml: "Malayalam",
    pa: "Punjabi",
    ur: "Urdu",
    sw: "Swahili",
    af: "Afrikaans",
    ca: "Catalan",
    gl: "Galician",
    eu: "Basque",
    fil: "Filipino",
    tl: "Tagalog",
};

const INVALID_DETECTED_LANGUAGE_CODES = new Set([
    "",
    "und",
    "unknown",
    "auto",
    "zxx",
    "mis",
]);

const INVALID_DETECTED_LANGUAGE_NAMES = new Set([
    "",
    "unknown",
    "undetermined",
    "unidentified",
    "n/a",
]);

export const BASIC_TARGET_LANGUAGES = [
    { value: "en", label: "English" },
    { value: "es", label: "Español" },
    { value: "fr", label: "Français" },
    { value: "de", label: "Deutsch" },
    { value: "it", label: "Italiano" },
    { value: "pt", label: "Português" },
    { value: "ru", label: "Русский" },
    { value: "ja", label: "日本語" },
    { value: "ko", label: "한국어" },
    { value: "zh", label: "中文" },
    { value: "ar", label: "العربية" },
    { value: "hi", label: "हिन्दी" },
] as const;

const LANGUAGE_CODE_LOOKUP = new Map<string, string>();
const LANGUAGE_NAME_LOOKUP = new Map<string, string>();

for (const [code, name] of Object.entries(LANGUAGE_NAMES)) {
    const normalizedCode = code.trim().toLowerCase();
    if (normalizedCode) {
        LANGUAGE_CODE_LOOKUP.set(normalizedCode, code);
    }

    const normalizedName = name.trim().toLowerCase();
    if (normalizedName && !LANGUAGE_NAME_LOOKUP.has(normalizedName)) {
        LANGUAGE_NAME_LOOKUP.set(normalizedName, code);
    }
}

for (const language of BASIC_TARGET_LANGUAGES) {
    const normalizedLabel = language.label.trim().toLowerCase();
    if (normalizedLabel) {
        LANGUAGE_NAME_LOOKUP.set(normalizedLabel, language.value);
    }
}

function normalizeLanguageInput(value: string | null | undefined): string {
    return (value || "").trim();
}

function normalizeDisplayLocale(locale: string | null | undefined): string {
    const normalized = (locale || "").trim().replace("_", "-");
    return normalized || "en";
}

function localizeWithIntlDisplayNames(
    languageCode: string,
    locale: string,
): string | null {
    if (typeof Intl === "undefined" || typeof Intl.DisplayNames !== "function") {
        return null;
    }

    try {
        const displayNames = new Intl.DisplayNames([locale], { type: "language" });
        const localized = displayNames.of(languageCode);
        if (localized && localized !== languageCode) {
            return localized;
        }
    } catch {
        // Fall through to static mapping.
    }

    return null;
}

function resolveLanguageCode(value: string | null | undefined): string | null {
    const normalizedValue = normalizeLanguageInput(value).toLowerCase();
    if (!normalizedValue) {
        return null;
    }

    const directCodeMatch = LANGUAGE_CODE_LOOKUP.get(normalizedValue);
    if (directCodeMatch) {
        return directCodeMatch;
    }

    const normalizedBaseCode = normalizedValue.split("-")[0];
    const baseCodeMatch = LANGUAGE_CODE_LOOKUP.get(normalizedBaseCode);
    if (baseCodeMatch) {
        return baseCodeMatch;
    }

    const nameMatch = LANGUAGE_NAME_LOOKUP.get(normalizedValue);
    if (nameMatch) {
        return nameMatch;
    }

    return null;
}

export function normalizeLanguageComparisonValue(
    value: string | null | undefined,
): string {
    const normalizedValue = normalizeLanguageInput(value);
    if (!normalizedValue) {
        return "";
    }

    const resolvedCode = resolveLanguageCode(normalizedValue);
    if (resolvedCode) {
        return resolvedCode.toLowerCase().split("-")[0];
    }

    return normalizedValue.toLowerCase();
}

export function getLanguageDisplayName(
    languageCode: string | null,
    locale: string = "en",
): string {
    const normalizedInput = normalizeLanguageInput(languageCode);
    if (!normalizedInput) {
        return "Unknown";
    }

    const resolvedCode = resolveLanguageCode(normalizedInput);
    const localeForDisplay = normalizeDisplayLocale(locale);

    const intlDisplayName = localizeWithIntlDisplayNames(
        resolvedCode || normalizedInput,
        localeForDisplay,
    );
    if (intlDisplayName) {
        return intlDisplayName;
    }

    if (resolvedCode) {
        const normalizedCode = resolvedCode.toLowerCase().split("-")[0];
        return (
            LANGUAGE_NAMES[resolvedCode] ||
            LANGUAGE_NAMES[normalizedCode] ||
            normalizedInput
        );
    }

    const normalizedCode = normalizedInput.toLowerCase().split("-")[0];
    return (
        LANGUAGE_NAMES[normalizedInput] ||
        LANGUAGE_NAMES[normalizedCode] ||
        normalizedInput
    );
}

export function getBasicTargetLanguageLabel(
    value: string,
    locale: string = "en",
): string {
    const normalizedValue = normalizeLanguageInput(value);
    if (!normalizedValue) {
        return getLanguageDisplayName("en", locale);
    }

    const basicMatchByValue = BASIC_TARGET_LANGUAGES.find(
        (lang) => lang.value.toLowerCase() === normalizedValue.toLowerCase(),
    );
    if (basicMatchByValue) {
        return getLanguageDisplayName(basicMatchByValue.value, locale);
    }

    const basicMatchByLabel = BASIC_TARGET_LANGUAGES.find(
        (lang) => lang.label.toLowerCase() === normalizedValue.toLowerCase(),
    );
    if (basicMatchByLabel) {
        return getLanguageDisplayName(basicMatchByLabel.value, locale);
    }

    return getLanguageDisplayName(normalizedValue, locale);
}

const GENERATED_INSTRUCTIONS_PREFIX = "Translate the following text to";

export function isGeneratedTranslationInstructions(instructions: string): boolean {
    return instructions.startsWith(GENERATED_INSTRUCTIONS_PREFIX);
}

export function appendExtraInstructions(
    instructions: string,
    extraInstructions: string,
): string {
    const extra = extraInstructions.trim();
    return extra ? `${instructions}\n\nAdditional instructions: ${extra}` : instructions;
}

export function buildBasicTranslationInstructions(targetLanguageLabel: string): string {
    return `${GENERATED_INSTRUCTIONS_PREFIX} ${targetLanguageLabel}. Keep the same meaning and tone. DO NOT add any additional text or explanations.`;
}

export function buildTranslationInstructionsWithDetection(
    detectedLanguage: string | null,
    detectedLanguageName: string | null,
    targetLanguageLabel: string,
    extraInstructions: string,
): string {
    const normalizedDetectedLanguage = normalizeLanguageComparisonValue(detectedLanguage);
    const normalizedDetectedLanguageName =
        normalizeLanguageComparisonValue(detectedLanguageName);
    const normalizedTargetLanguageName =
        normalizeLanguageComparisonValue(targetLanguageLabel);
    const hasDetectedSourceLanguage =
        !INVALID_DETECTED_LANGUAGE_CODES.has(normalizedDetectedLanguage) &&
        !INVALID_DETECTED_LANGUAGE_NAMES.has(normalizedDetectedLanguageName);

    let instructions;

    if (
        hasDetectedSourceLanguage &&
        normalizedDetectedLanguageName !== normalizedTargetLanguageName
    ) {
        instructions = `Translate the following text from ${detectedLanguageName} to ${targetLanguageLabel}.`;
    } else {
        instructions = `Translate this into ${targetLanguageLabel}.`;
    }

    instructions +=
        " Keep the same meaning and tone. DO NOT add any additional text or explanations.";

    return appendExtraInstructions(instructions, extraInstructions);
}

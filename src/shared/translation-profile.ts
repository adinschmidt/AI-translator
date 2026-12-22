import {
    PROVIDERS,
    isReasoningLevel,
    PROVIDER_DEFAULTS,
    canonicalizeProviderModelName,
    resolveProviderDefaults,
    type Provider,
    type ProviderSettings,
} from "./constants/providers";
import {
    BASIC_TARGET_LANGUAGE_DEFAULT,
    ADVANCED_TARGET_LANGUAGE_DEFAULT,
    DEFAULT_TRANSLATION_INSTRUCTIONS,
    DEBUG_MODE_DEFAULT,
    REDACTION_MODE_DEFAULT,
    SETTINGS_MODE_BASIC,
    type RedactionMode,
    type SettingsMode,
} from "./constants/settings";
import {
    appendExtraInstructions,
    buildBasicTranslationInstructions,
    buildTranslationInstructionsWithDetection,
    getBasicTargetLanguageLabel,
    isGeneratedTranslationInstructions,
} from "./constants/languages";
import type {
    EffectiveProviderSettings,
    ProviderSettingsMap,
    StorageGetResult,
} from "./storage";

export interface ProviderSettingsNormalizationResult {
    providerSettings: ProviderSettingsMap;
    migratedLegacyProviderSettings: boolean;
    normalizedProviderSettings: boolean;
}

export interface DetectedLanguage {
    language: string | null;
    languageName: string | null;
}

export interface TranslationProfileOptions {
    targetLanguage?: string | null;
    /** Names the source language in the prompt when the content script detected one. */
    detected?: DetectedLanguage | null;
    /** Locale used to name the target language. Defaults to English. */
    locale?: string;
}

export interface TranslationProfile {
    mode: SettingsMode;
    targetLanguageLabel: string;
    provider: EffectiveProviderSettings;
    debugMode: boolean;
    redactionMode: RedactionMode;
}

function isProvider(value: unknown): value is Provider {
    return typeof value === "string" && PROVIDERS.includes(value as Provider);
}

export function resolveActiveProvider(storage: StorageGetResult): Provider {
    return isProvider(storage.apiType) ? storage.apiType : "openai";
}

export function resolveSettingsMode(storage: StorageGetResult): SettingsMode {
    return storage.settingsMode || SETTINGS_MODE_BASIC;
}

export function resolveDebugMode(storage: StorageGetResult): boolean {
    return typeof storage.debugMode === "boolean"
        ? storage.debugMode
        : DEBUG_MODE_DEFAULT;
}

export function resolveTargetLanguage(
    storage: StorageGetResult,
    mode: SettingsMode = resolveSettingsMode(storage),
    override?: string | null,
): string {
    if (override?.trim()) {
        return override.trim();
    }

    return mode === SETTINGS_MODE_BASIC
        ? storage.basicTargetLanguage || BASIC_TARGET_LANGUAGE_DEFAULT
        : storage.advancedTargetLanguage || ADVANCED_TARGET_LANGUAGE_DEFAULT;
}

/**
 * Resolves the provider connection. Basic mode always uses the provider's
 * default model and endpoint, and ignores reasoning overrides.
 */
function resolveProviderConnection(
    storage: StorageGetResult,
    mode: SettingsMode,
): Omit<EffectiveProviderSettings, "translationInstructions"> {
    const apiType = resolveActiveProvider(storage);
    const defaults = PROVIDER_DEFAULTS[apiType];
    const perProvider = storage.providerSettings?.[apiType];
    // Versions without per-provider settings stored these at the top level.
    const stored = perProvider ?? storage;
    const apiKey = stored.apiKey || "";
    const apiEndpoint = stored.apiEndpoint || defaults.apiEndpoint;

    if (mode === SETTINGS_MODE_BASIC) {
        return {
            apiType,
            apiKey,
            // Cloudflare has no default endpoint because it contains an account ID.
            apiEndpoint: defaults.apiEndpoint || apiEndpoint,
            modelName: defaults.modelName,
        };
    }

    return {
        apiType,
        apiKey,
        apiEndpoint,
        modelName: canonicalizeProviderModelName(
            apiType,
            stored.modelName || defaults.modelName,
        ),
        ...(perProvider?.reasoningOverride === true &&
        isReasoningLevel(perProvider.reasoningLevel)
            ? { reasoning: perProvider.reasoningLevel }
            : {}),
    };
}

function resolveTranslationInstructions(
    storage: StorageGetResult,
    mode: SettingsMode,
    targetLanguageLabel: string,
    detected: DetectedLanguage | null | undefined,
): string {
    const isBasic = mode === SETTINGS_MODE_BASIC;
    const extraInstructions = isBasic ? "" : storage.extraInstructions || "";

    if (detected) {
        return buildTranslationInstructionsWithDetection(
            detected.language,
            detected.languageName,
            targetLanguageLabel,
            extraInstructions,
        );
    }

    // Old versions let users write full instructions per provider. Honor them
    // until the next Advanced mode save drops them.
    const custom =
        storage.providerSettings?.[resolveActiveProvider(storage)]
            ?.translationInstructions;
    if (!isBasic && custom && !isGeneratedTranslationInstructions(custom)) {
        return custom;
    }

    return appendExtraInstructions(
        buildBasicTranslationInstructions(targetLanguageLabel),
        extraInstructions,
    );
}

export function resolveTranslationProfile(
    storage: StorageGetResult,
    options: TranslationProfileOptions = {},
): TranslationProfile {
    const mode = resolveSettingsMode(storage);
    const targetLanguageLabel = getBasicTargetLanguageLabel(
        resolveTargetLanguage(storage, mode, options.targetLanguage),
        options.locale || "en",
    );

    return {
        mode,
        targetLanguageLabel,
        provider: {
            ...resolveProviderConnection(storage, mode),
            translationInstructions: resolveTranslationInstructions(
                storage,
                mode,
                targetLanguageLabel,
                options.detected,
            ),
        },
        debugMode: resolveDebugMode(storage),
        redactionMode: storage.redactionMode || REDACTION_MODE_DEFAULT,
    };
}

function hasLegacyProviderSettings(storage: StorageGetResult): boolean {
    return Boolean(storage.apiKey || storage.apiEndpoint || storage.modelName);
}

function resolveLegacyProviderSettings(storage: StorageGetResult): {
    provider: Provider;
    settings: ProviderSettings;
} {
    const provider = resolveActiveProvider(storage);
    return {
        provider,
        settings: {
            apiKey: storage.apiKey || "",
            apiEndpoint: storage.apiEndpoint || PROVIDER_DEFAULTS[provider].apiEndpoint,
            modelName:
                canonicalizeProviderModelName(
                    provider,
                    storage.modelName || PROVIDER_DEFAULTS[provider].modelName,
                ) || "",
        },
    };
}

export function normalizeProviderSettingsMap(
    storage: StorageGetResult,
): ProviderSettingsNormalizationResult {
    const providerSettings: ProviderSettingsMap = {
        ...(storage.providerSettings || {}),
    };
    let migratedLegacyProviderSettings = false;
    let normalizedProviderSettings = false;

    if (!storage.providerSettings && hasLegacyProviderSettings(storage)) {
        const legacy = resolveLegacyProviderSettings(storage);
        providerSettings[legacy.provider] = legacy.settings;
        migratedLegacyProviderSettings = true;
    }

    for (const provider of PROVIDERS) {
        if (!providerSettings[provider]) {
            providerSettings[provider] = resolveProviderDefaults(provider);
            continue;
        }

        const base = resolveProviderDefaults(provider);
        const resolvedModelName = providerSettings[provider].modelName || base.modelName;
        const canonicalModelName = canonicalizeProviderModelName(
            provider,
            resolvedModelName,
        );
        if (canonicalModelName !== resolvedModelName) {
            normalizedProviderSettings = true;
        }

        providerSettings[provider] = {
            reasoningOverride: providerSettings[provider].reasoningOverride === true,
            reasoningLevel: isReasoningLevel(providerSettings[provider].reasoningLevel)
                ? providerSettings[provider].reasoningLevel
                : "low",
            apiKey: providerSettings[provider].apiKey || "",
            apiEndpoint: providerSettings[provider].apiEndpoint || base.apiEndpoint,
            modelName: canonicalModelName,
            translationInstructions:
                providerSettings[provider].translationInstructions ||
                DEFAULT_TRANSLATION_INSTRUCTIONS,
        };
    }

    return {
        providerSettings,
        migratedLegacyProviderSettings,
        normalizedProviderSettings,
    };
}

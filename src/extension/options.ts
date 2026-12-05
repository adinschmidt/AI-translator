import {
    getStorage,
    setStorage,
    STORAGE_KEYS,
    type ProviderSettingsMap,
} from "../shared/storage";
import {
    PROVIDERS,
    isReasoningLevel,
    PROVIDER_DEFAULTS,
    PROVIDER_DISPLAY_NAMES,
    canonicalizeProviderModelName,
    resolveProviderDefaults,
    type Provider,
} from "../shared/constants/providers";
import {
    MODEL_FETCHABLE_PROVIDERS,
    buildCloudflareEndpoint,
    buildProviderModelsUrl,
    normalizeProviderModelList,
    parseCloudflareAccountId,
    parseProviderModels,
    providerRequiresModelApiKey,
    resolveProviderFallbackModels,
} from "../shared/provider-behavior";
import { normalizeProviderSettingsMap } from "../shared/translation-profile";
import {
    SETTINGS_MODE_BASIC,
    SETTINGS_MODE_ADVANCED,
    BASIC_TARGET_LANGUAGE_DEFAULT,
    ADVANCED_TARGET_LANGUAGE_DEFAULT,
    KEEP_SELECTION_POPUP_OPEN_DEFAULT,
    DEBUG_MODE_DEFAULT,
    UI_THEME_LIGHT,
    UI_THEME_DARK,
    UI_THEME_SYSTEM,
    UI_THEME_DEFAULT,
    REDACTION_MODE_DEFAULT,
    type SettingsMode,
    type UITheme,
} from "../shared/constants/settings";
import {
    BASIC_TARGET_LANGUAGES,
    getBasicTargetLanguageLabel,
    buildBasicTranslationInstructions,
} from "../shared/constants/languages";
import {
    getI18nMessageOrFallback,
    getActiveUIDirection,
    getActiveUILocale,
    getActiveUILanguagePreference,
    initializeI18n,
    initializeI18nFromStorage,
    normalizeUILanguagePreference,
    UI_LANGUAGE_DEFAULT,
    UI_LANGUAGE_OPTIONS,
    type UILanguagePreference,
} from "../shared/i18n";

const apiKeyInput = document.getElementById("api-key") as HTMLInputElement;
const apiEndpointInput = document.getElementById("api-endpoint") as HTMLInputElement;
const apiTypeSelect = document.getElementById("api-type") as HTMLSelectElement;
const statusMessage = document.getElementById("status-message") as HTMLElement;
const statusMessageText = document.getElementById("status-message-text") as HTMLElement;
const apiEndpointError = document.getElementById("api-endpoint-error") as HTMLElement;
const fillDefaultEndpointButton = document.getElementById(
    "fill-default-endpoint",
) as HTMLButtonElement;
const reasoningOverrideInput = document.getElementById(
    "reasoning-override",
) as HTMLInputElement;
const reasoningLevelSelect = document.getElementById(
    "reasoning-level",
) as HTMLSelectElement;
const reasoningLevelContainer = document.getElementById(
    "reasoning-level-container",
) as HTMLElement;
const reasoningQwenNote = document.getElementById("reasoning-qwen-note") as HTMLElement;

function updateReasoningControls(): void {
    reasoningLevelContainer.classList.toggle("hidden", !reasoningOverrideInput.checked);
    reasoningLevelSelect.disabled = !reasoningOverrideInput.checked;
}

const modelNameInput = document.getElementById("model-name") as HTMLInputElement;
const refreshModelsButton = document.getElementById(
    "refresh-models",
) as HTMLButtonElement;
const fillDefaultModelButton = document.getElementById(
    "fill-default-model",
) as HTMLButtonElement;
const modelListStatus = document.getElementById("model-list-status") as HTMLElement;
const modelOptionsContainer = document.getElementById(
    "model-options-container",
) as HTMLElement;
const modelOptionsList = document.getElementById(
    "model-options-list",
) as HTMLUListElement;
const modelOptionsEmpty = document.getElementById("model-options-empty") as HTMLElement;
const modelNameCombobox = document.getElementById("model-name-combobox") as HTMLElement;
const ollamaModelNote = document.getElementById("ollama-model-note") as HTMLElement;

const advancedTargetLanguageSelect = document.getElementById(
    "advanced-target-language",
) as HTMLSelectElement;
const advancedTargetLanguageCustomContainer = document.getElementById(
    "advanced-target-language-custom-container",
) as HTMLElement;
const advancedTargetLanguageCustomInput = document.getElementById(
    "advanced-target-language-custom",
) as HTMLInputElement;
const extraInstructionsInput = document.getElementById(
    "extra-instructions",
) as HTMLTextAreaElement;

const settingsModeInputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="settings-mode"]'),
);
const uiLanguageSelect = document.getElementById("ui-language") as HTMLSelectElement;
const uiThemeInputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="ui-theme"]'),
);
const modeSpecificElements = Array.from(
    document.querySelectorAll<HTMLElement>("[data-settings-mode]"),
);
const basicProviderSelect = document.getElementById(
    "basic-provider",
) as HTMLSelectElement;
const basicApiKeyInput = document.getElementById("basic-api-key") as HTMLInputElement;
const basicTargetLanguageSelect = document.getElementById(
    "basic-target-language",
) as HTMLSelectElement;
const basicTargetLanguageCustomContainer = document.getElementById(
    "basic-target-language-custom-container",
) as HTMLElement;
const basicTargetLanguageCustomInput = document.getElementById(
    "basic-target-language-custom",
) as HTMLInputElement;

const showTranslateButtonOnSelectionInput = document.getElementById(
    "show-translate-button-on-selection",
) as HTMLInputElement;
const keepSelectionPopupOpenInput = document.getElementById(
    "keep-selection-popup-open",
) as HTMLInputElement;
const debugModeInput = document.getElementById("debug-mode") as HTMLInputElement;
const redactSensitiveDataInput = document.getElementById(
    "redact-sensitive-data",
) as HTMLInputElement;

const apiKeyContainer = document
    .getElementById("api-key")
    ?.closest(".row") as HTMLElement;
// Basic and Advanced each have a field; both edit the account ID inside apiEndpointInput.
const cloudflareAccountIdInputs = Array.from(
    document.querySelectorAll<HTMLInputElement>(".cloudflare-account-id"),
);
const modelNameContainer = document.getElementById("model-name-container") as HTMLElement;
const providerKeyDocsLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>(
        "#provider-key-docs-link, #basic-provider-key-docs-link",
    ),
);
const helpDocsLink = document.getElementById(
    "help-docs-link",
) as HTMLAnchorElement | null;

const DOCS_BASE_URL = "https://adinschmidt.com/AI-translator";
const CUSTOM_TARGET_LANGUAGE_OPTION_VALUE = "__custom__";
const PROVIDER_DOC_ANCHORS: Record<Provider, string> = {
    openai: "openai",
    anthropic: "anthropic-claude",
    google: "google-gemini",
    groq: "groq",
    grok: "grok-xai",
    openrouter: "openrouter",
    cloudflare: "cloudflare-ai-gateway",
    nanogpt: "nanogpt",
    deepseek: "deepseek",
    mistral: "mistral-ai",
    qwen: "qwen-alibaba-dashscope",
    cerebras: "cerebras",
    ollama: "ollama-local",
};

interface ProviderModelOptionsState {
    models: string[];
    source: "dynamic" | "fallback";
    statusText: string;
}

type FieldStatusTone = "info" | "error";

let providerSettings: ProviderSettingsMap = {};
let settingsMode: SettingsMode = SETTINGS_MODE_BASIC;
let basicTargetLanguage = BASIC_TARGET_LANGUAGE_DEFAULT;
let advancedTargetLanguage = ADVANCED_TARGET_LANGUAGE_DEFAULT;
let extraInstructions = "";
let debugModeEnabled = DEBUG_MODE_DEFAULT;
let redactionEnabled = REDACTION_MODE_DEFAULT === "auto";
let uiTheme: UITheme = UI_THEME_DEFAULT;
let uiLanguagePreference: UILanguagePreference = UI_LANGUAGE_DEFAULT;
let systemThemeMediaQuery: MediaQueryList | null = null;
let providerModelOptionsState: Partial<Record<Provider, ProviderModelOptionsState>> = {};
let activeModelFetchRequestId = 0;
let isModelDropdownOpen = false;
let isModelFilterActive = false;
let activeModelOptionIndex = -1;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function t(key: string, fallback: string, substitutions?: string | string[]): string {
    return getI18nMessageOrFallback(key, fallback, substitutions);
}

function resolveDocsLocale(): string {
    return getActiveUILocale() || "en";
}

function getDocsUrl(path: string): string {
    const locale = resolveDocsLocale();
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const localizedPath =
        locale === "en" ? normalizedPath : `/${locale}${normalizedPath}`;
    return `${DOCS_BASE_URL}${localizedPath}`;
}

function populateUILanguageDropdown(): void {
    if (!uiLanguageSelect) {
        return;
    }

    uiLanguageSelect.textContent = "";

    const defaultOption = document.createElement("option");
    defaultOption.value = UI_LANGUAGE_DEFAULT;
    defaultOption.textContent = t(
        "optionsUiLanguageDefaultOption",
        "Default (Browser language)",
    );
    uiLanguageSelect.appendChild(defaultOption);

    for (const option of UI_LANGUAGE_OPTIONS) {
        const languageOption = document.createElement("option");
        languageOption.value = option.value;
        languageOption.textContent = option.label;
        uiLanguageSelect.appendChild(languageOption);
    }
}

function setUILanguageSelectValue(value: UILanguagePreference): void {
    if (!uiLanguageSelect) {
        return;
    }

    uiLanguageSelect.value = normalizeUILanguagePreference(value);
}

async function applyUILanguagePreference(
    preference: UILanguagePreference,
): Promise<void> {
    uiLanguagePreference = normalizeUILanguagePreference(preference);
    await initializeI18n(uiLanguagePreference);

    localizeOptionsPage();
    populateUILanguageDropdown();
    setUILanguageSelectValue(uiLanguagePreference);
    refreshTargetLanguageDropdownLabels();
}

function refreshTargetLanguageDropdownLabels(): void {
    const currentBasicValue = resolveTargetLanguageFromControls(
        basicTargetLanguageSelect,
        basicTargetLanguageCustomInput,
        BASIC_TARGET_LANGUAGE_DEFAULT,
    );
    const currentAdvancedValue = resolveTargetLanguageFromControls(
        advancedTargetLanguageSelect,
        advancedTargetLanguageCustomInput,
        ADVANCED_TARGET_LANGUAGE_DEFAULT,
    );

    populateBasicLanguageDropdown();
    populateAdvancedLanguageDropdown();

    basicTargetLanguage = applyTargetLanguageToControls(
        currentBasicValue,
        basicTargetLanguageSelect,
        basicTargetLanguageCustomInput,
        basicTargetLanguageCustomContainer,
        BASIC_TARGET_LANGUAGE_DEFAULT,
    );

    advancedTargetLanguage = applyTargetLanguageToControls(
        currentAdvancedValue,
        advancedTargetLanguageSelect,
        advancedTargetLanguageCustomInput,
        advancedTargetLanguageCustomContainer,
        ADVANCED_TARGET_LANGUAGE_DEFAULT,
    );
}

function localizeOptionsPage(): void {
    document.documentElement.lang = getActiveUILocale();
    document.documentElement.dir = getActiveUIDirection();

    const textElements = document.querySelectorAll<HTMLElement>("[data-i18n]");
    for (const element of textElements) {
        const key = element.dataset.i18n;
        if (!key) {
            continue;
        }

        const fallback = element.textContent || "";
        element.textContent = t(key, fallback);
    }

    const htmlElements = document.querySelectorAll<HTMLElement>("[data-i18n-html]");
    for (const element of htmlElements) {
        const key = element.dataset.i18nHtml;
        if (!key) {
            continue;
        }

        const fallback = element.innerHTML;
        element.innerHTML = t(key, fallback);
    }

    const placeholderElements = document.querySelectorAll<HTMLElement>(
        "[data-i18n-placeholder]",
    );
    for (const element of placeholderElements) {
        const key = element.dataset.i18nPlaceholder;
        if (!key) {
            continue;
        }

        const inputElement = element as HTMLInputElement | HTMLTextAreaElement;
        const fallback = inputElement.getAttribute("placeholder") || "";
        inputElement.setAttribute("placeholder", t(key, fallback));
    }

    const ariaElements = document.querySelectorAll<HTMLElement>("[data-i18n-aria-label]");
    for (const element of ariaElements) {
        const key = element.dataset.i18nAriaLabel;
        if (!key) {
            continue;
        }

        const fallback = element.getAttribute("aria-label") || "";
        element.setAttribute("aria-label", t(key, fallback));
    }

    const titleElement = document.querySelector("title");
    if (titleElement && titleElement.dataset.i18n) {
        const fallback = titleElement.textContent || "";
        titleElement.textContent = t(titleElement.dataset.i18n, fallback);
    }
}

function updateDocsLinks(): void {
    if (helpDocsLink) {
        helpDocsLink.href = getDocsUrl("/getting-started");
    }

    if (apiTypeSelect) {
        updateProviderDocsLink(apiTypeSelect.value || "openai");
    }
}

function normalizeUITheme(value: unknown): UITheme {
    return value === UI_THEME_LIGHT ||
        value === UI_THEME_DARK ||
        value === UI_THEME_SYSTEM
        ? value
        : UI_THEME_DEFAULT;
}

function resolveUITheme(theme: UITheme): typeof UI_THEME_LIGHT | typeof UI_THEME_DARK {
    if (theme === UI_THEME_SYSTEM) {
        return window.matchMedia("(prefers-color-scheme: dark)").matches
            ? UI_THEME_DARK
            : UI_THEME_LIGHT;
    }

    return theme;
}

function applyTheme(theme: UITheme): void {
    const resolvedTheme = resolveUITheme(theme);
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.resolvedTheme = resolvedTheme;
}

function updateThemeSelectionUI(theme: UITheme): void {
    for (const input of uiThemeInputs) {
        input.checked = input.value === theme;
    }
}

function ensureSystemThemeWatcher(): void {
    if (systemThemeMediaQuery || !window.matchMedia) {
        return;
    }

    systemThemeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const onSystemThemeChange = () => {
        if (uiTheme === UI_THEME_SYSTEM) {
            applyTheme(uiTheme);
        }
    };

    if (typeof systemThemeMediaQuery.addEventListener === "function") {
        systemThemeMediaQuery.addEventListener("change", onSystemThemeChange);
        return;
    }

    if (typeof systemThemeMediaQuery.addListener === "function") {
        systemThemeMediaQuery.addListener(onSystemThemeChange);
    }
}

function resolveBuiltInTargetLanguageValue(
    value: string | null | undefined,
): string | null {
    const normalizedValue = value?.trim().toLowerCase();
    if (!normalizedValue) {
        return null;
    }

    for (const language of BASIC_TARGET_LANGUAGES) {
        if (language.value.toLowerCase() === normalizedValue) {
            return language.value;
        }

        if (language.label.toLowerCase() === normalizedValue) {
            return language.value;
        }
    }

    return null;
}

function populateTargetLanguageDropdown(selectEl: HTMLSelectElement): void {
    selectEl.textContent = "";

    for (const lang of BASIC_TARGET_LANGUAGES) {
        const option = document.createElement("option");
        option.value = lang.value;
        option.textContent = lang.label;
        selectEl.appendChild(option);
    }

    const customOption = document.createElement("option");
    customOption.value = CUSTOM_TARGET_LANGUAGE_OPTION_VALUE;
    customOption.textContent = t("optionsCustomOptionLabel", "Custom…");
    selectEl.appendChild(customOption);
}

function populateProviderDropdown(select: HTMLSelectElement | null): void {
    if (!select) return;
    select.textContent = "";
    for (const id of PROVIDERS) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = PROVIDER_DISPLAY_NAMES[id];
        select.appendChild(option);
    }
}

function populateBasicLanguageDropdown(): void {
    if (!basicTargetLanguageSelect) {
        return;
    }

    populateTargetLanguageDropdown(basicTargetLanguageSelect);
}

function populateAdvancedLanguageDropdown(): void {
    if (!advancedTargetLanguageSelect) {
        return;
    }

    populateTargetLanguageDropdown(advancedTargetLanguageSelect);
}

function setCustomTargetLanguageVisibility(
    container: HTMLElement | null,
    selectEl: HTMLSelectElement | null,
): void {
    if (!container || !selectEl) {
        return;
    }

    const isCustom = selectEl.value === CUSTOM_TARGET_LANGUAGE_OPTION_VALUE;
    container.classList.toggle("hidden", !isCustom);
}

function normalizeStoredTargetLanguage(
    value: string | null | undefined,
    fallback: string,
): string {
    const normalized = value?.trim() || "";
    return normalized || fallback;
}

function resolveTargetLanguageFromControls(
    selectEl: HTMLSelectElement | null,
    customInput: HTMLInputElement | null,
    fallback: string,
): string {
    if (!selectEl) {
        return fallback;
    }

    if (selectEl.value === CUSTOM_TARGET_LANGUAGE_OPTION_VALUE) {
        const customValue = customInput?.value.trim() || "";
        return customValue || fallback;
    }

    return selectEl.value || fallback;
}

function applyTargetLanguageToControls(
    value: string,
    selectEl: HTMLSelectElement | null,
    customInput: HTMLInputElement | null,
    customContainer: HTMLElement | null,
    fallback: string,
): string {
    const normalizedValue = normalizeStoredTargetLanguage(value, fallback);
    const builtInValue = resolveBuiltInTargetLanguageValue(normalizedValue);
    const isBuiltIn = builtInValue !== null;

    if (selectEl) {
        selectEl.value = builtInValue || CUSTOM_TARGET_LANGUAGE_OPTION_VALUE;
    }

    if (customInput) {
        customInput.value = isBuiltIn ? "" : normalizedValue;
    }

    setCustomTargetLanguageVisibility(customContainer, selectEl);

    return builtInValue || normalizedValue;
}

async function fetchOllamaModels(baseUrl: string): Promise<string[]> {
    const url = `${baseUrl.replace(/\/+$/, "")}/api/tags`;
    console.log("options.ts: Fetching Ollama models from:", url);

    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const data = await response.json();
        const models = (data.models || []).map((m: { name: string }) => m.name);
        console.log("options.ts: Fetched Ollama models:", models);
        return models;
    } catch (error) {
        console.error("options.ts: Error fetching Ollama models:", error);
        throw error;
    }
}

function truncateErrorDetails(details: string, maxLength = 180): string {
    const normalized = details.replace(/\s+/g, " ").trim();
    if (!normalized) {
        return "";
    }
    if (normalized.length <= maxLength) {
        return normalized;
    }
    return `${normalized.slice(0, maxLength - 1)}…`;
}

/** Pulls the human-readable message out of a provider's JSON error body. */
function extractProviderErrorMessage(body: string): string {
    try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed === "object" && parsed !== null && "error" in parsed) {
            const error = parsed.error;
            if (typeof error === "string") {
                return error;
            }
            if (
                typeof error === "object" &&
                error !== null &&
                "message" in error &&
                typeof error.message === "string"
            ) {
                return error.message;
            }
        }
    } catch {
        // Not JSON, so the body itself is the best description available.
    }
    return body;
}

async function fetchJsonOrThrow(url: string, init?: RequestInit): Promise<any> {
    const response = await fetch(url, init);
    if (!response.ok) {
        const details = truncateErrorDetails(
            extractProviderErrorMessage(await response.text()),
        );
        const status = [`HTTP ${response.status}`, response.statusText]
            .filter(Boolean)
            .join(" ");
        throw new Error(details ? `${status}: ${details}` : status);
    }
    return response.json();
}

function getProviderDisplayName(provider: Provider): string {
    return PROVIDER_DISPLAY_NAMES[provider] || provider;
}

function resolveModelFetchSettings(provider: Provider): {
    apiKey: string;
    apiEndpoint: string;
    modelName: string;
} {
    const settings = providerSettings[provider] || resolveProviderDefaults(provider);
    const isActiveProvider = apiTypeSelect.value === provider;

    return {
        apiKey: isActiveProvider ? apiKeyInput.value.trim() : settings.apiKey || "",
        apiEndpoint: isActiveProvider
            ? apiEndpointInput.value.trim()
            : settings.apiEndpoint || "",
        modelName: isActiveProvider
            ? canonicalizeProviderModelName(provider, modelNameInput.value.trim())
            : canonicalizeProviderModelName(provider, settings.modelName || ""),
    };
}

function resolveFallbackModels(provider: Provider, currentModel = ""): string[] {
    return resolveProviderFallbackModels(
        provider,
        currentModel,
        canonicalizeProviderModelName,
    );
}

function setModelListStatus(message: string, tone: FieldStatusTone = "info"): void {
    if (!modelListStatus) {
        return;
    }
    modelListStatus.textContent = message;
    modelListStatus.classList.toggle("is-error", tone === "error");
}

/** Shows or clears the error under the endpoint field. */
function setEndpointError(message: string): void {
    apiEndpointError.textContent = message;
    apiEndpointError.classList.toggle("hidden", message === "");
    if (message) {
        apiEndpointInput.setAttribute("aria-invalid", "true");
    } else {
        apiEndpointInput.removeAttribute("aria-invalid");
    }
}

function isValidEndpoint(value: string): boolean {
    return value === "" || URL.canParse(value);
}

function getModelOptionButtons(): HTMLButtonElement[] {
    if (!modelOptionsList) {
        return [];
    }

    return Array.from(
        modelOptionsList.querySelectorAll<HTMLButtonElement>(".model-option-button"),
    );
}

function setModelDropdownExpanded(isExpanded: boolean): void {
    if (!modelNameInput) {
        return;
    }

    modelNameInput.setAttribute("aria-expanded", isExpanded ? "true" : "false");
}

function setActiveModelOption(index: number): void {
    const buttons = getModelOptionButtons();
    if (buttons.length === 0) {
        activeModelOptionIndex = -1;
        return;
    }

    let nextIndex = index;
    if (nextIndex < 0) {
        nextIndex = buttons.length - 1;
    } else if (nextIndex >= buttons.length) {
        nextIndex = 0;
    }

    activeModelOptionIndex = nextIndex;
    for (let i = 0; i < buttons.length; i++) {
        const isActive = i === activeModelOptionIndex;
        buttons[i].classList.toggle("is-active", isActive);
        buttons[i].setAttribute("aria-selected", isActive ? "true" : "false");
    }

    buttons[activeModelOptionIndex].scrollIntoView({ block: "nearest" });
}

function clearActiveModelOption(): void {
    const buttons = getModelOptionButtons();
    activeModelOptionIndex = -1;
    for (const button of buttons) {
        button.classList.remove("is-active");
        button.setAttribute("aria-selected", "false");
    }
}

function closeModelDropdown(): void {
    isModelDropdownOpen = false;
    clearActiveModelOption();
    if (modelOptionsContainer) {
        modelOptionsContainer.classList.add("hidden");
    }
    setModelDropdownExpanded(false);
}

/**
 * Opening the list shows every model with the saved one checked. Typing
 * narrows it to matches.
 */
function openModelDropdown(provider: Provider, filter = false): void {
    if (settingsMode !== SETTINGS_MODE_ADVANCED) {
        return;
    }

    isModelDropdownOpen = true;
    isModelFilterActive = filter;
    renderModelOptions(provider, modelNameInput.value);
}

function renderModelOptions(provider: Provider, query: string): void {
    updateDefaultActions();
    if (!modelOptionsContainer || !modelOptionsList || !modelOptionsEmpty) {
        return;
    }

    const state = providerModelOptionsState[provider];
    const options = state?.models || resolveFallbackModels(provider, query);
    const trimmedQuery = query.trim();
    const normalizedQuery = trimmedQuery.toLowerCase();
    const filteredOptions =
        normalizedQuery && isModelFilterActive
            ? options.filter((model) => model.toLowerCase().includes(normalizedQuery))
            : options;
    const isListedModel = options.some(
        (model) => model.toLowerCase() === normalizedQuery,
    );

    modelOptionsList.textContent = "";
    modelOptionsEmpty.textContent = "";
    modelOptionsEmpty.classList.add("hidden");

    if (filteredOptions.length > 0) {
        for (const model of filteredOptions.slice(0, 100)) {
            const item = document.createElement("li");
            item.className = "model-options-item";
            const button = document.createElement("button");
            button.type = "button";
            button.className = "model-option-button";
            button.textContent = model;
            button.classList.toggle(
                "is-current",
                model.toLowerCase() === normalizedQuery,
            );
            button.setAttribute("role", "option");
            button.setAttribute("aria-selected", "false");
            button.addEventListener("mouseenter", () => {
                const buttons = getModelOptionButtons();
                const index = buttons.indexOf(button);
                if (index >= 0) {
                    setActiveModelOption(index);
                }
            });
            button.addEventListener("click", () => {
                modelNameInput.value = model;
                autoSaveSetting();
                closeModelDropdown();
            });
            item.appendChild(button);
            modelOptionsList.appendChild(item);
        }

        if (filteredOptions.length > 100) {
            modelOptionsEmpty.textContent = t(
                "optionsModelStatusShowingFirstN",
                "Showing the first $1 models. Keep typing to narrow results.",
                "100",
            );
            modelOptionsEmpty.classList.remove("hidden");
        }
    }

    if (trimmedQuery && !isListedModel) {
        const item = document.createElement("li");
        item.className = "model-options-item is-custom";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "model-option-button";
        button.textContent = t(
            "optionsModelStatusUseCustomModelName",
            'Use custom model name: "$1"',
            trimmedQuery,
        );
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", "false");
        button.addEventListener("click", () => {
            modelNameInput.value = trimmedQuery;
            autoSaveSetting();
            closeModelDropdown();
        });
        item.appendChild(button);
        modelOptionsList.appendChild(item);
    }

    if (!modelOptionsList.hasChildNodes()) {
        modelOptionsEmpty.textContent = t(
            "optionsModelStatusNoModelsAvailable",
            "No models available. Enter a custom model name.",
        );
        modelOptionsEmpty.classList.remove("hidden");
    }

    const shouldShowDropdown =
        isModelDropdownOpen && settingsMode === SETTINGS_MODE_ADVANCED;
    modelOptionsContainer.classList.toggle("hidden", !shouldShowDropdown);
    setModelDropdownExpanded(shouldShowDropdown);

    if (!shouldShowDropdown) {
        clearActiveModelOption();
        return;
    }

    const buttons = getModelOptionButtons();
    if (buttons.length === 0) {
        activeModelOptionIndex = -1;
        return;
    }

    if (activeModelOptionIndex >= buttons.length) {
        activeModelOptionIndex = buttons.length - 1;
    }

    if (activeModelOptionIndex >= 0) {
        setActiveModelOption(activeModelOptionIndex);
    } else {
        clearActiveModelOption();
    }
}

async function fetchProviderModels(
    provider: Provider,
    apiEndpoint: string,
    apiKey: string,
): Promise<string[]> {
    if (provider === "ollama") {
        return fetchOllamaModels(apiEndpoint || PROVIDER_DEFAULTS.ollama.apiEndpoint);
    }

    if (providerRequiresModelApiKey(provider) && !apiKey) {
        throw new Error(
            t("optionsModelErrorAddApiKey", "Add an API key to fetch live models."),
        );
    }

    const modelsUrl = buildProviderModelsUrl(apiEndpoint, provider);
    if (!modelsUrl) {
        throw new Error(
            t("optionsModelErrorInvalidEndpointUrl", "Invalid endpoint URL."),
        );
    }

    if (provider === "google") {
        const url = new URL(modelsUrl);
        url.searchParams.set("key", apiKey);
        const data = await fetchJsonOrThrow(url.toString());
        return parseProviderModels(provider, data);
    }

    if (provider === "anthropic") {
        const data = await fetchJsonOrThrow(modelsUrl, {
            headers: {
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
            },
        });
        return parseProviderModels(provider, data);
    }

    const data = await fetchJsonOrThrow(modelsUrl, {
        headers: {
            Authorization: `Bearer ${apiKey}`,
        },
    });
    return parseProviderModels(provider, data);
}

async function refreshModelOptionsForProvider(
    provider: Provider,
    forceRefresh = false,
): Promise<void> {
    const existingState = providerModelOptionsState[provider];
    if (!forceRefresh && existingState) {
        if (apiTypeSelect.value === provider) {
            setModelListStatus(
                existingState.statusText,
                existingState.source === "fallback" ? "error" : "info",
            );
            renderModelOptions(provider, modelNameInput.value);
            if (refreshModelsButton) {
                updateRefreshModelsButtonState();
            }
        }
        return;
    }

    const requestId = ++activeModelFetchRequestId;
    if (apiTypeSelect.value === provider) {
        setModelListStatus(t("optionsModelStatusLoadingModels", "Loading models..."));
        if (refreshModelsButton) {
            refreshModelsButton.disabled = true;
        }
    }

    const settings = resolveModelFetchSettings(provider);
    const fallbackModels = resolveFallbackModels(provider, settings.modelName);

    let nextState: ProviderModelOptionsState;
    try {
        if (!MODEL_FETCHABLE_PROVIDERS.has(provider)) {
            throw new Error(
                t(
                    "optionsModelErrorLiveDiscoveryUnavailable",
                    "Live model discovery is not available for this provider.",
                ),
            );
        }

        const dynamicModels = normalizeProviderModelList(
            (
                await fetchProviderModels(provider, settings.apiEndpoint, settings.apiKey)
            ).map((model) => canonicalizeProviderModelName(provider, model)),
        );

        if (dynamicModels.length === 0) {
            throw new Error(
                t(
                    "optionsModelErrorProviderReturnedNoModels",
                    "Provider returned no models.",
                ),
            );
        }

        nextState = {
            models: normalizeProviderModelList([...dynamicModels, settings.modelName]),
            source: "dynamic",
            statusText: t(
                "optionsModelStatusLoadedFromProvider",
                "Loaded $1 model(s) from $2.",
                [String(dynamicModels.length), getProviderDisplayName(provider)],
            ),
        };
    } catch (error) {
        const rawReason = error instanceof Error ? error.message : String(error);
        const reason = /[.!?。]$/.test(rawReason) ? rawReason : `${rawReason}.`;
        nextState = {
            models: fallbackModels,
            source: "fallback",
            statusText: fallbackModels.length
                ? t(
                      "optionsModelStatusFallbackWithSuggestions",
                      "$1 Showing built-in suggestions.",
                      reason,
                  )
                : t(
                      "optionsModelStatusFallbackCustomOnly",
                      "$1 Enter a custom model name.",
                      reason,
                  ),
        };
        console.warn(
            `options.ts: Falling back to built-in models for provider ${provider}:`,
            reason,
        );
    }

    providerModelOptionsState[provider] = nextState;

    if (requestId !== activeModelFetchRequestId) {
        return;
    }

    if (apiTypeSelect.value === provider) {
        // A malformed endpoint already shows its own error under that field.
        if (isValidEndpoint(settings.apiEndpoint)) {
            setModelListStatus(
                nextState.statusText,
                nextState.source === "fallback" ? "error" : "info",
            );
        } else {
            setModelListStatus("");
        }
        renderModelOptions(provider, modelNameInput.value);
        if (refreshModelsButton) {
            updateRefreshModelsButtonState();
        }
    }
}

function invalidateModelOptionsForProvider(provider: Provider): void {
    delete providerModelOptionsState[provider];
}

function updateProviderDocsLink(provider: string): void {
    const anchor = PROVIDER_DOC_ANCHORS[provider as Provider] || "general-setup";
    for (const link of providerKeyDocsLinks) {
        link.href = `${getDocsUrl("/providers")}#${anchor}`;
    }
}

function syncCloudflareAccountIdInputs(): void {
    const accountId = parseCloudflareAccountId(apiEndpointInput.value);
    for (const input of cloudflareAccountIdInputs) {
        if (input !== document.activeElement) {
            input.value = accountId;
        }
    }
}

function updateProviderUI(provider: string): void {
    updateProviderDocsLink(provider);

    const safeProvider: Provider =
        provider && PROVIDERS.includes(provider as Provider)
            ? (provider as Provider)
            : "openai";
    const isOllama = safeProvider === "ollama";
    const isBasicMode = settingsMode === SETTINGS_MODE_BASIC;

    reasoningQwenNote.classList.toggle("hidden", safeProvider !== "qwen");

    if (modelNameContainer) {
        modelNameContainer.classList.toggle("hidden", isBasicMode);
    }

    if (apiKeyContainer) {
        apiKeyContainer.classList.toggle("hidden", isOllama || isBasicMode);
    }

    for (const input of cloudflareAccountIdInputs) {
        input.closest(".row")?.classList.toggle("hidden", safeProvider !== "cloudflare");
    }

    if (ollamaModelNote) {
        ollamaModelNote.classList.toggle("hidden", !isOllama || isBasicMode);
    }

    if (modelOptionsContainer) {
        modelOptionsContainer.classList.toggle(
            "hidden",
            isBasicMode || !isModelDropdownOpen,
        );
    }

    if (isBasicMode) {
        setModelListStatus("");
        closeModelDropdown();
        return;
    }

    void refreshModelOptionsForProvider(safeProvider, false);
    updateRefreshModelsButtonState();
}

// "Use default" has nothing to offer while the field already holds the default, or the provider has none.
function updateDefaultActions(): void {
    const defaults = resolveProviderDefaults(apiTypeSelect.value);
    fillDefaultEndpointButton?.classList.toggle(
        "hidden",
        !defaults.apiEndpoint || apiEndpointInput.value.trim() === defaults.apiEndpoint,
    );
    fillDefaultModelButton?.classList.toggle(
        "hidden",
        modelNameInput.value.trim() === defaults.modelName,
    );
}

function updateRefreshModelsButtonState(): void {
    if (!refreshModelsButton) {
        return;
    }

    const provider = apiTypeSelect.value as Provider;

    if (!MODEL_FETCHABLE_PROVIDERS.has(provider)) {
        refreshModelsButton.style.display = "none";
        return;
    }

    refreshModelsButton.style.display = "";

    if (!providerRequiresModelApiKey(provider)) {
        refreshModelsButton.disabled = false;
        return;
    }

    const key = apiKeyInput.value.trim();
    refreshModelsButton.disabled = !key;
}

function updateSettingsModeUI(): void {
    for (const element of modeSpecificElements) {
        element.classList.toggle("hidden", element.dataset.settingsMode !== settingsMode);
    }
}

async function loadSettings(): Promise<void> {
    console.log("options.ts: Attempting to load settings...");

    try {
        const result = await getStorage([
            "apiKey",
            "apiEndpoint",
            "apiType",
            "modelName",
            "providerSettings",
            "translationInstructions",
            STORAGE_KEYS.SETTINGS_MODE,
            STORAGE_KEYS.BASIC_TARGET_LANGUAGE,
            STORAGE_KEYS.ADVANCED_TARGET_LANGUAGE,
            STORAGE_KEYS.EXTRA_INSTRUCTIONS,
            STORAGE_KEYS.SHOW_TRANSLATE_BUTTON_ON_SELECTION,
            STORAGE_KEYS.KEEP_SELECTION_POPUP_OPEN,
            STORAGE_KEYS.DEBUG_MODE,
            STORAGE_KEYS.REDACTION_MODE,
            STORAGE_KEYS.UI_THEME,
            STORAGE_KEYS.UI_LANGUAGE,
        ]);

        console.log("options.ts: Raw settings loaded from storage:", result);

        settingsMode = (result.settingsMode as SettingsMode) || SETTINGS_MODE_BASIC;
        basicTargetLanguage = result.basicTargetLanguage || BASIC_TARGET_LANGUAGE_DEFAULT;
        advancedTargetLanguage =
            result.advancedTargetLanguage || ADVANCED_TARGET_LANGUAGE_DEFAULT;
        extraInstructions = result.extraInstructions || "";
        uiTheme = normalizeUITheme(result.uiTheme);
        applyTheme(uiTheme);
        updateThemeSelectionUI(uiTheme);

        if (result.translationInstructions && !result.extraInstructions) {
            const oldInstructions = result.translationInstructions;
            if (!oldInstructions.startsWith("Translate the following text to")) {
                extraInstructions = oldInstructions;
                console.log(
                    "options.ts: Migrated old translationInstructions to extraInstructions",
                );
            }
        }

        const shouldPersistModeMigration =
            !result.settingsMode || !result.basicTargetLanguage;

        const needsPersistShowButtonSetting =
            typeof result.showTranslateButtonOnSelection !== "boolean";

        const showButtonSetting =
            typeof result.showTranslateButtonOnSelection === "boolean"
                ? result.showTranslateButtonOnSelection
                : true;

        const needsPersistKeepPopupSetting =
            typeof result.keepSelectionPopupOpen !== "boolean";

        const keepPopupSetting =
            typeof result.keepSelectionPopupOpen === "boolean"
                ? result.keepSelectionPopupOpen
                : KEEP_SELECTION_POPUP_OPEN_DEFAULT;

        const needsPersistDebugModeSetting = typeof result.debugMode !== "boolean";
        debugModeEnabled =
            typeof result.debugMode === "boolean" ? result.debugMode : DEBUG_MODE_DEFAULT;
        const needsPersistRedactionModeSetting =
            typeof result.redactionMode === "undefined";
        redactionEnabled = result.redactionMode !== "off"; // "auto" or undefined → true
        const needsPersistUIThemeSetting =
            normalizeUITheme(result.uiTheme) !== result.uiTheme;
        const normalizedUILanguage = normalizeUILanguagePreference(result.uiLanguage);
        const needsPersistUILanguageSetting = normalizedUILanguage !== result.uiLanguage;
        uiLanguagePreference = normalizedUILanguage;
        if (uiLanguagePreference !== getActiveUILanguagePreference()) {
            await applyUILanguagePreference(uiLanguagePreference);
            updateDocsLinks();
        } else {
            setUILanguageSelectValue(uiLanguagePreference);
        }

        if (
            shouldPersistModeMigration ||
            needsPersistShowButtonSetting ||
            needsPersistKeepPopupSetting ||
            needsPersistDebugModeSetting ||
            needsPersistRedactionModeSetting ||
            needsPersistUIThemeSetting ||
            needsPersistUILanguageSetting
        ) {
            setStorage({
                [STORAGE_KEYS.SETTINGS_MODE]: settingsMode,
                [STORAGE_KEYS.BASIC_TARGET_LANGUAGE]: basicTargetLanguage,
                [STORAGE_KEYS.ADVANCED_TARGET_LANGUAGE]: advancedTargetLanguage,
                [STORAGE_KEYS.EXTRA_INSTRUCTIONS]: extraInstructions,
                [STORAGE_KEYS.SHOW_TRANSLATE_BUTTON_ON_SELECTION]: showButtonSetting,
                [STORAGE_KEYS.KEEP_SELECTION_POPUP_OPEN]: keepPopupSetting,
                [STORAGE_KEYS.DEBUG_MODE]: debugModeEnabled,
                [STORAGE_KEYS.REDACTION_MODE]: redactionEnabled ? "auto" : "off",
                [STORAGE_KEYS.UI_THEME]: uiTheme,
                [STORAGE_KEYS.UI_LANGUAGE]: uiLanguagePreference,
            }).catch((error) => {
                console.error("options.ts: Error persisting mode migration:", error);
            });
        }

        for (const input of settingsModeInputs) {
            input.checked = input.value === settingsMode;
        }

        populateBasicLanguageDropdown();
        populateAdvancedLanguageDropdown();

        basicTargetLanguage = applyTargetLanguageToControls(
            basicTargetLanguage,
            basicTargetLanguageSelect,
            basicTargetLanguageCustomInput,
            basicTargetLanguageCustomContainer,
            BASIC_TARGET_LANGUAGE_DEFAULT,
        );

        advancedTargetLanguage = applyTargetLanguageToControls(
            advancedTargetLanguage,
            advancedTargetLanguageSelect,
            advancedTargetLanguageCustomInput,
            advancedTargetLanguageCustomContainer,
            ADVANCED_TARGET_LANGUAGE_DEFAULT,
        );

        if (extraInstructionsInput) {
            extraInstructionsInput.value = extraInstructions;
        }

        updateSettingsModeUI();

        if (showTranslateButtonOnSelectionInput) {
            const current = result.showTranslateButtonOnSelection;
            showTranslateButtonOnSelectionInput.checked =
                typeof current === "boolean" ? current : true;
        }

        if (keepSelectionPopupOpenInput) {
            const current = result.keepSelectionPopupOpen;
            keepSelectionPopupOpenInput.checked =
                typeof current === "boolean"
                    ? current
                    : KEEP_SELECTION_POPUP_OPEN_DEFAULT;
        }

        if (debugModeInput) {
            debugModeInput.checked = debugModeEnabled;
        }

        if (redactSensitiveDataInput) {
            redactSensitiveDataInput.checked = redactionEnabled;
        }

        const normalizedProviderSettings = normalizeProviderSettingsMap(result);
        providerSettings = normalizedProviderSettings.providerSettings;

        if (normalizedProviderSettings.migratedLegacyProviderSettings) {
            console.log(
                "options.ts: Migrated legacy settings into providerSettings:",
                providerSettings,
            );
            setStorage({ providerSettings }).catch((error) => {
                console.error(
                    "options.ts: Error persisting provider settings migration:",
                    error,
                );
            });
        }

        if (normalizedProviderSettings.normalizedProviderSettings) {
            setStorage({ providerSettings }).catch((error) => {
                console.error(
                    "options.ts: Error persisting canonicalized provider settings:",
                    error,
                );
            });
        }

        let initialProvider: Provider =
            result.apiType && PROVIDERS.includes(result.apiType as Provider)
                ? (result.apiType as Provider)
                : "openai";

        apiTypeSelect.value = initialProvider;

        if (basicProviderSelect) {
            basicProviderSelect.value = initialProvider;
        }

        applyProviderToForm(initialProvider);

        if (settingsMode === SETTINGS_MODE_BASIC) {
            applyBasicSettingsToUI(initialProvider);
        }
    } catch (error) {
        console.error("options.ts: Error loading settings:", error);
        displayStatus(
            t(
                "optionsStatusErrorLoadingSettings",
                "Error loading settings: $1",
                error instanceof Error ? error.message : String(error),
            ),
            true,
        );
    }
}

function applyProviderToForm(provider: string): void {
    const settings = providerSettings[provider] || resolveProviderDefaults(provider);
    const safeProvider: Provider =
        provider && PROVIDERS.includes(provider as Provider)
            ? (provider as Provider)
            : "openai";
    const normalizedModelName = canonicalizeProviderModelName(
        safeProvider,
        settings.modelName || "",
    );

    if (normalizedModelName && normalizedModelName !== settings.modelName) {
        providerSettings[safeProvider] = {
            ...settings,
            modelName: normalizedModelName,
        };
    }

    console.log(`options.ts: Applying settings for provider ${provider}: `, settings);

    apiKeyInput.value = settings.apiKey || "";
    apiEndpointInput.value = settings.apiEndpoint || "";
    syncCloudflareAccountIdInputs();
    setEndpointError("");
    modelNameInput.value = normalizedModelName || settings.modelName || "";
    reasoningOverrideInput.checked = settings.reasoningOverride === true;
    reasoningLevelSelect.value = settings.reasoningLevel || "low";
    updateReasoningControls();

    renderModelOptions(safeProvider, modelNameInput.value);
    updateProviderUI(provider);
}

function applyBasicSettingsToUI(provider: string): void {
    const settings = providerSettings[provider] || resolveProviderDefaults(provider);

    if (basicProviderSelect) {
        basicProviderSelect.value = PROVIDERS.includes(provider as Provider)
            ? provider
            : "openai";
    }

    if (basicApiKeyInput) {
        basicApiKeyInput.value = settings.apiKey || "";
    }

    basicTargetLanguage = applyTargetLanguageToControls(
        basicTargetLanguage,
        basicTargetLanguageSelect,
        basicTargetLanguageCustomInput,
        basicTargetLanguageCustomContainer,
        BASIC_TARGET_LANGUAGE_DEFAULT,
    );
}

function autoSaveSetting(): void {
    updateDefaultActions();
    if (debounceTimer) {
        clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(saveSetting, 300);
}

async function saveSetting(): Promise<void> {
    console.log("options.ts: saveSetting function called.");

    const isBasic = settingsMode === SETTINGS_MODE_BASIC;

    if (isBasic) {
        const selectedProvider = basicProviderSelect?.value || "openai";
        const provider: Provider = PROVIDERS.includes(selectedProvider as Provider)
            ? (selectedProvider as Provider)
            : "openai";

        const apiKey = basicApiKeyInput?.value.trim() || "";
        const defaults = resolveProviderDefaults(provider);
        const targetLanguageValue = resolveTargetLanguageFromControls(
            basicTargetLanguageSelect,
            basicTargetLanguageCustomInput,
            BASIC_TARGET_LANGUAGE_DEFAULT,
        );
        const targetLanguageLabel = getBasicTargetLanguageLabel(targetLanguageValue);
        const translationInstructions =
            buildBasicTranslationInstructions(targetLanguageLabel);

        // Basic mode translates with the provider defaults at request time, so
        // the stored model and endpoint stay as Advanced mode left them.
        const existing = providerSettings[provider] ?? defaults;
        providerSettings[provider] = {
            ...existing,
            apiKey,
            // Cloudflare has no default endpoint; keep the account-specific one.
            apiEndpoint: defaults.apiEndpoint
                ? existing.apiEndpoint
                : apiEndpointInput.value.trim(),
            translationInstructions,
        };

        basicTargetLanguage = targetLanguageValue;

        try {
            await setStorage({
                providerSettings,
                apiType: provider,
                [STORAGE_KEYS.SETTINGS_MODE]: settingsMode,
                [STORAGE_KEYS.BASIC_TARGET_LANGUAGE]: basicTargetLanguage,
                [STORAGE_KEYS.DEBUG_MODE]: debugModeInput?.checked ?? debugModeEnabled,
                [STORAGE_KEYS.REDACTION_MODE]: redactSensitiveDataInput?.checked
                    ? "auto"
                    : "off",
                [STORAGE_KEYS.UI_THEME]: uiTheme,
            });
            displayStatus(t("optionsStatusSettingsSaved", "Settings saved"), false);
        } catch (error) {
            console.error("options.ts: Error saving basic settings:", error);
            displayStatus(
                t(
                    "optionsStatusErrorSaving",
                    "Error saving: $1",
                    error instanceof Error ? error.message : String(error),
                ),
                true,
            );
        }

        return;
    }

    const currentProvider = apiTypeSelect.value;
    const apiKey = apiKeyInput.value.trim();
    const apiEndpoint = apiEndpointInput.value.trim();
    const rawModelName = modelNameInput.value.trim();
    const modelName = canonicalizeProviderModelName(
        currentProvider as Provider,
        rawModelName,
    );

    if (modelName !== rawModelName) {
        modelNameInput.value = modelName;
    }

    advancedTargetLanguage = resolveTargetLanguageFromControls(
        advancedTargetLanguageSelect,
        advancedTargetLanguageCustomInput,
        ADVANCED_TARGET_LANGUAGE_DEFAULT,
    );
    extraInstructions = extraInstructionsInput?.value.trim() || "";

    console.log(
        `options.ts: Saving for provider = ${currentProvider}: apiKey =***, apiEndpoint = ${apiEndpoint}, modelName = ${modelName}, targetLang = ${advancedTargetLanguage}`,
    );

    if (!isValidEndpoint(apiEndpoint)) {
        console.warn("options.ts: Invalid API Endpoint URL format.");
        setEndpointError(
            t("optionsStatusInvalidEndpointFormat", "Invalid endpoint URL format."),
        );
        return;
    }
    setEndpointError("");

    if (!providerSettings[currentProvider]) {
        providerSettings[currentProvider] = resolveProviderDefaults(currentProvider);
    }
    providerSettings[currentProvider] = {
        reasoningOverride: reasoningOverrideInput.checked,
        reasoningLevel: isReasoningLevel(reasoningLevelSelect.value)
            ? reasoningLevelSelect.value
            : "low",
        apiKey,
        apiEndpoint,
        modelName,
    };

    console.log(
        "options.ts: Attempting to save providerSettings to chrome.storage.sync...",
    );

    try {
        await setStorage({
            providerSettings,
            apiType: currentProvider as Provider,
            [STORAGE_KEYS.SETTINGS_MODE]: settingsMode,
            [STORAGE_KEYS.BASIC_TARGET_LANGUAGE]: basicTargetLanguage,
            [STORAGE_KEYS.ADVANCED_TARGET_LANGUAGE]: advancedTargetLanguage,
            [STORAGE_KEYS.EXTRA_INSTRUCTIONS]: extraInstructions,
            [STORAGE_KEYS.DEBUG_MODE]: debugModeInput?.checked ?? debugModeEnabled,
            [STORAGE_KEYS.REDACTION_MODE]: redactSensitiveDataInput?.checked
                ? "auto"
                : "off",
            [STORAGE_KEYS.UI_THEME]: uiTheme,
        });
        console.log("options.ts: Provider settings saved successfully.");
        displayStatus(t("optionsStatusSettingsSaved", "Settings saved"), false);
    } catch (error) {
        console.error("options.ts: Error saving settings:", error);
        displayStatus(
            t(
                "optionsStatusErrorSaving",
                "Error saving: $1",
                error instanceof Error ? error.message : String(error),
            ),
            true,
        );
    }
}

let statusTimeout: ReturnType<typeof setTimeout> | null = null;
function displayStatus(message: string, isError = false): void {
    statusMessageText.textContent = message;
    statusMessage.classList.toggle("status-toast-error", isError);
    statusMessage.classList.add("is-visible");

    if (statusTimeout) {
        clearTimeout(statusTimeout);
    }
    statusTimeout = setTimeout(() => {
        statusMessage.classList.remove("is-visible");
    }, 3000);
}

document.addEventListener("DOMContentLoaded", async () => {
    console.log("options.ts: DOMContentLoaded event fired.");

    await initializeI18nFromStorage();
    uiLanguagePreference = getActiveUILanguagePreference();
    populateUILanguageDropdown();
    setUILanguageSelectValue(uiLanguagePreference);
    localizeOptionsPage();
    populateUILanguageDropdown();
    setUILanguageSelectValue(uiLanguagePreference);
    updateDocsLinks();
    ensureSystemThemeWatcher();
    applyTheme(uiTheme);
    updateThemeSelectionUI(uiTheme);

    populateProviderDropdown(basicProviderSelect);
    populateProviderDropdown(apiTypeSelect);
    populateBasicLanguageDropdown();
    populateAdvancedLanguageDropdown();
    loadSettings();

    for (const modeInput of settingsModeInputs) {
        modeInput.addEventListener("change", () => {
            if (!modeInput.checked) {
                return;
            }
            settingsMode =
                modeInput.value === SETTINGS_MODE_ADVANCED
                    ? SETTINGS_MODE_ADVANCED
                    : SETTINGS_MODE_BASIC;

            // Carry the target language over from the mode being left.
            if (settingsMode === SETTINGS_MODE_ADVANCED) {
                advancedTargetLanguage = applyTargetLanguageToControls(
                    basicTargetLanguage,
                    advancedTargetLanguageSelect,
                    advancedTargetLanguageCustomInput,
                    advancedTargetLanguageCustomContainer,
                    ADVANCED_TARGET_LANGUAGE_DEFAULT,
                );
            } else {
                basicTargetLanguage = advancedTargetLanguage;
            }

            const activeProvider = apiTypeSelect.value;

            if (basicProviderSelect) {
                basicProviderSelect.value = PROVIDERS.includes(activeProvider as Provider)
                    ? activeProvider
                    : "openai";
            }

            applyProviderToForm(activeProvider);
            applyBasicSettingsToUI(activeProvider);
            updateSettingsModeUI();

            setStorage({
                [STORAGE_KEYS.SETTINGS_MODE]: settingsMode,
                [STORAGE_KEYS.BASIC_TARGET_LANGUAGE]: basicTargetLanguage,
                [STORAGE_KEYS.ADVANCED_TARGET_LANGUAGE]: advancedTargetLanguage,
                [STORAGE_KEYS.SHOW_TRANSLATE_BUTTON_ON_SELECTION]:
                    showTranslateButtonOnSelectionInput?.checked ?? true,
                [STORAGE_KEYS.KEEP_SELECTION_POPUP_OPEN]:
                    keepSelectionPopupOpenInput?.checked ??
                    KEEP_SELECTION_POPUP_OPEN_DEFAULT,
                [STORAGE_KEYS.DEBUG_MODE]: debugModeInput?.checked ?? debugModeEnabled,
                [STORAGE_KEYS.REDACTION_MODE]: redactSensitiveDataInput?.checked
                    ? "auto"
                    : "off",
                [STORAGE_KEYS.UI_THEME]: uiTheme,
            }).catch((error) => {
                console.error("options.ts: Error saving settings mode:", error);
            });

            autoSaveSetting();
        });
    }

    if (basicProviderSelect) {
        basicProviderSelect.addEventListener("change", () => {
            const provider = basicProviderSelect.value;
            const safeProvider: Provider = PROVIDERS.includes(provider as Provider)
                ? (provider as Provider)
                : "openai";

            apiTypeSelect.value = safeProvider;
            applyProviderToForm(safeProvider);
            applyBasicSettingsToUI(safeProvider);
            autoSaveSetting();
        });
    }

    if (basicApiKeyInput) {
        basicApiKeyInput.addEventListener("input", autoSaveSetting);
    }

    if (basicTargetLanguageSelect) {
        basicTargetLanguageSelect.addEventListener("change", () => {
            setCustomTargetLanguageVisibility(
                basicTargetLanguageCustomContainer,
                basicTargetLanguageSelect,
            );
            basicTargetLanguage = resolveTargetLanguageFromControls(
                basicTargetLanguageSelect,
                basicTargetLanguageCustomInput,
                BASIC_TARGET_LANGUAGE_DEFAULT,
            );
            autoSaveSetting();
        });
    }

    if (basicTargetLanguageCustomInput) {
        basicTargetLanguageCustomInput.addEventListener("input", () => {
            if (
                basicTargetLanguageSelect?.value !== CUSTOM_TARGET_LANGUAGE_OPTION_VALUE
            ) {
                return;
            }

            basicTargetLanguage = resolveTargetLanguageFromControls(
                basicTargetLanguageSelect,
                basicTargetLanguageCustomInput,
                BASIC_TARGET_LANGUAGE_DEFAULT,
            );
            autoSaveSetting();
        });
    }

    if (advancedTargetLanguageSelect) {
        advancedTargetLanguageSelect.addEventListener("change", () => {
            setCustomTargetLanguageVisibility(
                advancedTargetLanguageCustomContainer,
                advancedTargetLanguageSelect,
            );
            advancedTargetLanguage = resolveTargetLanguageFromControls(
                advancedTargetLanguageSelect,
                advancedTargetLanguageCustomInput,
                ADVANCED_TARGET_LANGUAGE_DEFAULT,
            );
            autoSaveSetting();
        });
        console.log(
            "options.ts: Change listener added to advanced-target-language select.",
        );
    }

    if (advancedTargetLanguageCustomInput) {
        advancedTargetLanguageCustomInput.addEventListener("input", () => {
            if (
                advancedTargetLanguageSelect?.value !==
                CUSTOM_TARGET_LANGUAGE_OPTION_VALUE
            ) {
                return;
            }

            advancedTargetLanguage = resolveTargetLanguageFromControls(
                advancedTargetLanguageSelect,
                advancedTargetLanguageCustomInput,
                ADVANCED_TARGET_LANGUAGE_DEFAULT,
            );
            autoSaveSetting();
        });
    }

    if (extraInstructionsInput) {
        extraInstructionsInput.addEventListener("input", () => {
            extraInstructions = extraInstructionsInput.value.trim();
            autoSaveSetting();
        });
        console.log("options.ts: Input listener added to extra-instructions textarea.");
    }

    if (showTranslateButtonOnSelectionInput) {
        showTranslateButtonOnSelectionInput.addEventListener("change", () => {
            setStorage({
                [STORAGE_KEYS.SHOW_TRANSLATE_BUTTON_ON_SELECTION]:
                    showTranslateButtonOnSelectionInput.checked,
            }).catch((error) => {
                console.error("options.ts: Error saving show button setting:", error);
            });
            displayStatus(t("optionsStatusSettingsSaved", "Settings saved"), false);
        });
    }

    if (keepSelectionPopupOpenInput) {
        keepSelectionPopupOpenInput.addEventListener("change", () => {
            setStorage({
                [STORAGE_KEYS.KEEP_SELECTION_POPUP_OPEN]:
                    keepSelectionPopupOpenInput.checked,
            }).catch((error) => {
                console.error(
                    "options.ts: Error saving popup persistence setting:",
                    error,
                );
            });
            displayStatus(t("optionsStatusSettingsSaved", "Settings saved"), false);
        });
    }

    if (debugModeInput) {
        debugModeInput.addEventListener("change", () => {
            debugModeEnabled = debugModeInput.checked;
            setStorage({
                [STORAGE_KEYS.DEBUG_MODE]: debugModeEnabled,
            }).catch((error) => {
                console.error("options.ts: Error saving debug mode setting:", error);
            });
            displayStatus(t("optionsStatusSettingsSaved", "Settings saved"), false);
        });
    }

    if (redactSensitiveDataInput) {
        redactSensitiveDataInput.addEventListener("change", () => {
            redactionEnabled = redactSensitiveDataInput.checked;
            setStorage({
                [STORAGE_KEYS.REDACTION_MODE]: redactionEnabled ? "auto" : "off",
            }).catch((error) => {
                console.error("options.ts: Error saving redaction mode setting:", error);
            });
            displayStatus(t("optionsStatusSettingsSaved", "Settings saved"), false);
        });
    }

    if (uiThemeInputs.length > 0) {
        for (const input of uiThemeInputs) {
            input.addEventListener("change", () => {
                if (!input.checked) {
                    return;
                }

                uiTheme = normalizeUITheme(input.value);
                applyTheme(uiTheme);
                updateThemeSelectionUI(uiTheme);

                setStorage({
                    [STORAGE_KEYS.UI_THEME]: uiTheme,
                }).catch((error) => {
                    console.error("options.ts: Error saving theme setting:", error);
                });

                displayStatus(t("optionsStatusThemeUpdated", "Theme updated"), false);
            });
        }
    }

    if (uiLanguageSelect) {
        uiLanguageSelect.addEventListener("change", async () => {
            const selected = normalizeUILanguagePreference(uiLanguageSelect.value);

            try {
                await setStorage({
                    [STORAGE_KEYS.UI_LANGUAGE]: selected,
                });

                await applyUILanguagePreference(selected);
                updateDocsLinks();

                displayStatus(
                    t("optionsStatusLanguageUpdated", "Language updated"),
                    false,
                );
            } catch (error) {
                console.error("options.ts: Error saving UI language setting:", error);
                displayStatus(
                    t(
                        "optionsStatusErrorSavingLanguage",
                        "Error saving language setting: $1",
                        error instanceof Error ? error.message : String(error),
                    ),
                    true,
                );
            }
        });
    }

    if (apiKeyInput) {
        apiKeyInput.addEventListener("input", () => {
            autoSaveSetting();
            if (settingsMode === SETTINGS_MODE_ADVANCED) {
                const provider = apiTypeSelect.value as Provider;
                invalidateModelOptionsForProvider(provider);
                renderModelOptions(provider, modelNameInput.value);
                setModelListStatus(
                    t(
                        "optionsModelStatusCredentialsChanged",
                        "Credentials changed. Click Refresh models to load live models.",
                    ),
                );
                updateRefreshModelsButtonState();
            }
        });
        apiKeyInput.addEventListener("change", () => {
            if (settingsMode !== SETTINGS_MODE_ADVANCED) {
                return;
            }
            const provider = apiTypeSelect.value as Provider;
            void refreshModelOptionsForProvider(provider, true);
        });
        console.log("options.ts: Auto-save listener added to api-key input.");
    }

    if (apiEndpointInput) {
        apiEndpointInput.addEventListener("input", () => {
            syncCloudflareAccountIdInputs();
            autoSaveSetting();
            if (isValidEndpoint(apiEndpointInput.value.trim())) {
                setEndpointError("");
            }
            if (settingsMode === SETTINGS_MODE_ADVANCED) {
                const provider = apiTypeSelect.value as Provider;
                invalidateModelOptionsForProvider(provider);
                renderModelOptions(provider, modelNameInput.value);
                setModelListStatus(
                    t(
                        "optionsModelStatusEndpointChanged",
                        "Endpoint changed. Click Refresh models to load models from this endpoint.",
                    ),
                );
            }
        });
        apiEndpointInput.addEventListener("change", () => {
            if (settingsMode !== SETTINGS_MODE_ADVANCED) {
                return;
            }
            const provider = apiTypeSelect.value as Provider;
            void refreshModelOptionsForProvider(provider, true);
        });
        console.log("options.ts: Auto-save listener added to api-endpoint input.");
    }

    for (const input of cloudflareAccountIdInputs) {
        input.addEventListener("input", () => {
            apiEndpointInput.value = buildCloudflareEndpoint(input.value);
            apiEndpointInput.dispatchEvent(new Event("input"));
        });
        input.addEventListener("change", () => {
            apiEndpointInput.dispatchEvent(new Event("change"));
        });
    }

    reasoningOverrideInput.addEventListener("change", () => {
        updateReasoningControls();
        void saveSetting();
    });
    reasoningLevelSelect.addEventListener("change", () => void saveSetting());

    if (apiTypeSelect) {
        apiTypeSelect.addEventListener("change", (event) => {
            const selectedApiType = (event.target as HTMLSelectElement).value;
            console.log("options.ts: Provider changed to:", selectedApiType);

            if (!providerSettings[selectedApiType]) {
                providerSettings[selectedApiType] =
                    resolveProviderDefaults(selectedApiType);
            }

            applyProviderToForm(selectedApiType);

            console.log("options.ts: Saving selection change to storage.");
            setStorage({
                providerSettings,
                apiType: selectedApiType as Provider,
                [STORAGE_KEYS.SETTINGS_MODE]: settingsMode,
                [STORAGE_KEYS.BASIC_TARGET_LANGUAGE]: basicTargetLanguage,
                [STORAGE_KEYS.UI_THEME]: uiTheme,
            })
                .then(() => {
                    console.log("options.ts: Provider selection saved.");
                    displayStatus(
                        t("optionsStatusProviderSwitched", "Provider switched."),
                        false,
                    );
                })
                .catch((error) => {
                    console.error("options.ts: Error saving apiType on change:", error);
                    displayStatus(
                        t(
                            "optionsStatusErrorSavingProviderSelection",
                            "Error saving provider selection: $1",
                            error instanceof Error ? error.message : String(error),
                        ),
                        true,
                    );
                });
        });
        console.log("options.ts: Change event listener added to api-type select.");
    }

    if (modelNameInput) {
        modelNameInput.addEventListener("input", () => {
            autoSaveSetting();
            const provider = apiTypeSelect.value as Provider;
            openModelDropdown(provider, true);
        });
        modelNameInput.addEventListener("focus", () => {
            const provider = apiTypeSelect.value as Provider;
            openModelDropdown(provider);
        });
        modelNameInput.addEventListener("click", () => {
            const provider = apiTypeSelect.value as Provider;
            openModelDropdown(provider);
        });
        modelNameInput.addEventListener("keydown", (event) => {
            if (settingsMode !== SETTINGS_MODE_ADVANCED) {
                return;
            }

            const provider = apiTypeSelect.value as Provider;
            const buttons = getModelOptionButtons();

            if (event.key === "ArrowDown") {
                event.preventDefault();
                openModelDropdown(provider, isModelDropdownOpen && isModelFilterActive);
                setActiveModelOption(
                    activeModelOptionIndex < 0 ? 0 : activeModelOptionIndex + 1,
                );
                return;
            }

            if (event.key === "ArrowUp") {
                event.preventDefault();
                openModelDropdown(provider, isModelDropdownOpen && isModelFilterActive);
                const dropdownButtons = getModelOptionButtons();
                setActiveModelOption(
                    activeModelOptionIndex < 0
                        ? dropdownButtons.length - 1
                        : activeModelOptionIndex - 1,
                );
                return;
            }

            if (event.key === "Enter" && isModelDropdownOpen) {
                if (
                    activeModelOptionIndex >= 0 &&
                    activeModelOptionIndex < buttons.length
                ) {
                    event.preventDefault();
                    buttons[activeModelOptionIndex].click();
                    return;
                }

                if (modelNameInput.value.trim()) {
                    closeModelDropdown();
                }
                return;
            }

            if (event.key === "Escape" && isModelDropdownOpen) {
                event.preventDefault();
                closeModelDropdown();
            }
        });
        console.log("options.ts: Auto-save listener added to model-name input.");
    }

    if (fillDefaultEndpointButton) {
        fillDefaultEndpointButton.addEventListener("click", () => {
            console.log("options.ts: Fill Default Endpoint button clicked.");
            const selectedApiType = apiTypeSelect.value;
            const defaults = resolveProviderDefaults(selectedApiType);

            if (defaults.apiEndpoint) {
                apiEndpointInput.value = defaults.apiEndpoint;
                setEndpointError("");
                console.log(
                    `options.ts: Filled endpoint with default for ${selectedApiType}: ${defaults.apiEndpoint}`,
                );
                invalidateModelOptionsForProvider(selectedApiType as Provider);
                setModelListStatus(
                    t(
                        "optionsModelStatusEndpointResetDefault",
                        "Endpoint reset to default. Click Refresh models to load live models.",
                    ),
                );
                autoSaveSetting();
            } else {
                console.warn(
                    `options.ts: No default endpoint found for provider: ${selectedApiType}`,
                );
                displayStatus(
                    t(
                        "optionsStatusNoDefaultEndpointForProvider",
                        "No default endpoint available for $1.",
                        selectedApiType,
                    ),
                    true,
                );
            }
        });
        console.log(
            "options.ts: Click event listener added to fill default endpoint button.",
        );
    } else {
        console.error("options.ts: Could not find fill default endpoint button element!");
    }

    if (fillDefaultModelButton) {
        fillDefaultModelButton.addEventListener("click", () => {
            console.log("options.ts: Fill Default Model button clicked.");
            const selectedApiType = apiTypeSelect.value;
            const defaults = resolveProviderDefaults(selectedApiType);

            if (defaults.modelName) {
                modelNameInput.value = defaults.modelName;
                console.log(
                    `options.ts: Filled model name with default for ${selectedApiType}: ${defaults.modelName}`,
                );
                renderModelOptions(selectedApiType as Provider, modelNameInput.value);
                autoSaveSetting();
            } else {
                console.warn(
                    `options.ts: No default model found for provider: ${selectedApiType}`,
                );
                displayStatus(
                    t(
                        "optionsStatusNoDefaultModelForProvider",
                        "No default model available for $1.",
                        selectedApiType,
                    ),
                    true,
                );
            }
        });
        console.log(
            "options.ts: Click event listener added to fill default model button.",
        );
    } else {
        console.error("options.ts: Could not find fill default model button element!");
    }

    if (refreshModelsButton) {
        refreshModelsButton.addEventListener("click", async () => {
            if (settingsMode !== SETTINGS_MODE_ADVANCED) {
                return;
            }

            const provider = apiTypeSelect.value as Provider;
            console.log(
                "options.ts: Refresh models button clicked for provider:",
                provider,
            );
            invalidateModelOptionsForProvider(provider);
            await refreshModelOptionsForProvider(provider, true);
        });
        console.log("options.ts: Click event listener added to refresh models button.");
    }

    document.addEventListener("mousedown", (event) => {
        const target = event.target as Node | null;
        if (!target || !modelNameCombobox || modelNameCombobox.contains(target)) {
            return;
        }

        closeModelDropdown();
    });

    document.addEventListener("focusin", (event) => {
        const target = event.target as Node | null;
        if (!target || !modelNameCombobox || modelNameCombobox.contains(target)) {
            return;
        }

        closeModelDropdown();
    });
});

console.log("options.ts: Script loaded.");

import type { Provider, ProviderSettings, ReasoningLevel } from "./constants/providers";
import type { SettingsMode, UITheme, RedactionMode } from "./constants/settings";

export type { Provider, ProviderSettings, SettingsMode };

export const STORAGE_KEYS = {
    SETTINGS_MODE: "settingsMode",
    BASIC_TARGET_LANGUAGE: "basicTargetLanguage",
    ADVANCED_TARGET_LANGUAGE: "advancedTargetLanguage",
    EXTRA_INSTRUCTIONS: "extraInstructions",
    SHOW_TRANSLATE_BUTTON_ON_SELECTION: "showTranslateButtonOnSelection",
    KEEP_SELECTION_POPUP_OPEN: "keepSelectionPopupOpen",
    DEBUG_MODE: "debugMode",
    REDACTION_MODE: "redactionMode",
    UI_THEME: "uiTheme",
    UI_LANGUAGE: "uiLanguage",
    API_KEY: "apiKey",
    API_ENDPOINT: "apiEndpoint",
    API_TYPE: "apiType",
    MODEL_NAME: "modelName",
    PROVIDER_SETTINGS: "providerSettings",
    TRANSLATION_INSTRUCTIONS: "translationInstructions",
} as const;

export interface ProviderSettingsMap {
    [provider: string]: ProviderSettings;
}

export interface SyncStorage {
    settingsMode: SettingsMode;
    basicTargetLanguage: string;
    advancedTargetLanguage: string;
    extraInstructions: string;
    showTranslateButtonOnSelection: boolean;
    keepSelectionPopupOpen: boolean;
    debugMode: boolean;
    redactionMode: RedactionMode;
    uiTheme: UITheme;
    uiLanguage: string;
    apiKey: string;
    apiEndpoint: string;
    apiType: Provider;
    modelName: string;
    providerSettings: ProviderSettingsMap;
    translationInstructions?: string;
}

export type StorageGetResult = Partial<SyncStorage>;

export function getStorage<K extends keyof StorageGetResult>(
    keys: K[],
): Promise<Pick<StorageGetResult, K>> {
    return new Promise((resolve, reject) => {
        chrome.storage.sync.get(keys, (result) => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            resolve(result as Pick<StorageGetResult, K>);
        });
    });
}

export function setStorage(data: Partial<SyncStorage>): Promise<void> {
    return new Promise((resolve, reject) => {
        chrome.storage.sync.set(data, () => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            resolve();
        });
    });
}

export function onStorageChanged(
    callback: (
        changes: { [key: string]: chrome.storage.StorageChange },
        areaName: string,
    ) => void,
): void {
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "sync") {
            callback(changes, areaName);
        }
    });
}

export interface EffectiveProviderSettings {
    reasoning?: ReasoningLevel;
    apiKey: string;
    apiEndpoint: string;
    modelName: string;
    translationInstructions: string;
    apiType: Provider;
}

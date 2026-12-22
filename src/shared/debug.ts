import { DEBUG_MODE_DEFAULT } from "./constants/settings";

let enabled: boolean = DEBUG_MODE_DEFAULT;

export function isDebugMode(): boolean {
    return enabled;
}

/** Accepts the raw stored setting; anything but a boolean means the default. */
export function setDebugMode(value: unknown): void {
    enabled = typeof value === "boolean" ? value : DEBUG_MODE_DEFAULT;
}

/** Logs only in debug mode. Never pass API keys or unredacted page content. */
export function debugLog(...args: unknown[]): void {
    if (enabled) {
        console.log("[AI Translator Debug]", ...args);
    }
}

export function debugError(...args: unknown[]): void {
    if (enabled) {
        console.error("[AI Translator Debug]", ...args);
    }
}

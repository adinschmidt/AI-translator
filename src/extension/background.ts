import { generateText, streamText } from "ai";
import { resolveProviderModel } from "./provider-model";

import {
    STORAGE_KEYS,
    getStorage,
    type EffectiveProviderSettings,
} from "../shared/storage";
import {
    type BackgroundToContentMessage,
    type ContentToBackgroundMessage,
    type DisplayTranslationMessage,
    type MessageListener,
    type MessageResponse,
    type PortMessageListener,
    type HtmlTranslationResultPortMessage,
    HTML_TRANSLATION_PORT_NAME,
    STREAM_PORT_NAME,
} from "../shared/messaging";
import {
    DEBUG_MODE_DEFAULT,
    UI_THEME_DEFAULT,
    DEFAULT_SYSTEM_PROMPT,
    INSTRUCT_SYSTEM_PROMPT,
    HTML_PRESERVING_SYSTEM_PROMPT,
    HTML_PRESERVING_STRICT_PROMPT,
    CHARS_PER_TOKEN_ESTIMATE,
    MAX_BATCH_INPUT_TOKENS,
    MAX_BATCH_UNITS,
    HTML_UNIT_SEPARATOR,
    STREAM_UPDATE_THROTTLE_MS,
    STREAM_KEEP_ALIVE_INTERVAL_MS,
    RATE_LIMIT_MAX_RETRIES,
    RATE_LIMIT_BASE_DELAY_MS,
    RATE_LIMIT_MAX_DELAY_MS,
    RATE_LIMIT_BACKOFF_MULTIPLIER,
    buildStandardPrompt,
    buildInstructPrompt,
    createRequestId,
    isInstructModelName,
    stripThinkBlocks,
    type RedactionMode,
} from "../shared/constants/settings";
import { type Provider } from "../shared/constants/providers";
import { debugError, debugLog, setDebugMode } from "../shared/debug";
import { shouldStripProviderReasoning } from "../shared/provider-behavior";
import {
    resolveTranslationProfile,
    type DetectedLanguage,
} from "../shared/translation-profile";
import {
    createHtmlTranslationResultPortMessage,
    createStreamTranslationUpdateMessage,
    isCancelHTMLTranslationPortMessage,
    isStartHTMLTranslationPortMessage,
} from "../shared/runtime-jobs";
import {
    hasUsableProviderSettings,
    resolveSelectedModelName,
    runSelectedTextTranslationRequest,
    type SelectedTextTranslationAdapters,
    type SelectedTextTranslationRequest,
    type TranslationTarget,
} from "./translation-request";
import {
    ensureI18nReady,
    getActiveUILocale,
    getI18nMessageOrFallback,
    initializeI18nFromStorage,
    UI_LANGUAGE_DEFAULT,
    UI_LANGUAGE_STORAGE_KEY,
} from "../shared/i18n";
import {
    protectHtmlAttributeValues,
    redactSensitiveHTML,
    restoreHtmlAttributeValues,
} from "../shared/sensitive";

/**
 * Apply redaction to text/HTML based on the user's redaction-mode setting and
 * return the (possibly redacted) text.  Logs a summary when items are found.
 */
function applyRedaction(text: string, mode: RedactionMode): string {
    const r = redactSensitiveHTML(text, mode);
    if (r.redactionCount > 0) {
        debugLog(
            `Redacted ${r.redactionCount} sensitive item(s): ${r.typesDetected.join(", ")}`,
        );
        return r.redactedText;
    }
    return text;
}

interface PreparedTranslationInput {
    text: string;
    restoreTranslatedOutput: (translatedText: string) => string;
}

function prepareTranslationInput(
    text: string,
    redactionMode: RedactionMode,
): PreparedTranslationInput {
    const { protectedHtml, attributeValues } = protectHtmlAttributeValues(text);
    return {
        text: applyRedaction(protectedHtml, redactionMode),
        restoreTranslatedOutput: (translatedText: string) =>
            restoreHtmlAttributeValues(translatedText, attributeValues),
    };
}

interface StreamState {
    request: SelectedTextTranslationRequest;
    controller: AbortController;
    port: chrome.runtime.Port;
    throttleTimer: ReturnType<typeof setTimeout> | null;
    keepAliveTimer: ReturnType<typeof setInterval>;
}

interface HTMLUnit {
    id: string | number;
    html: string;
}

interface HTMLTranslationResult {
    id: string | number;
    translatedHtml: string;
    error?: string;
}

interface BatchMeta {
    batchIndex: number;
    batchCount: number;
    batchSize: number;
    subBatchIndex?: number;
    subBatchCount?: number;
    subBatchSize?: number;
}

type OnBatchResultsCallback = (
    results: HTMLTranslationResult[],
    meta?: BatchMeta,
) => void;

const activeStreams = new Map<number, StreamState>();

/** Every setting that shapes a translation request. */
const TRANSLATION_STORAGE_KEYS = [
    STORAGE_KEYS.API_KEY,
    STORAGE_KEYS.API_ENDPOINT,
    STORAGE_KEYS.API_TYPE,
    STORAGE_KEYS.MODEL_NAME,
    STORAGE_KEYS.PROVIDER_SETTINGS,
    STORAGE_KEYS.SETTINGS_MODE,
    STORAGE_KEYS.BASIC_TARGET_LANGUAGE,
    STORAGE_KEYS.ADVANCED_TARGET_LANGUAGE,
    STORAGE_KEYS.EXTRA_INSTRUCTIONS,
    STORAGE_KEYS.DEBUG_MODE,
    STORAGE_KEYS.REDACTION_MODE,
];

function t(key: string, fallback: string, substitutions?: string | string[]): string {
    return getI18nMessageOrFallback(key, fallback, substitutions);
}

function createLocalizedContextMenus(): void {
    chrome.contextMenus.removeAll(() => {
        chrome.contextMenus.create({
            id: "translateSelectedText",
            title: t("contextMenuTranslateSelectedText", "Translate Selected Text"),
            contexts: ["selection"],
        });

        chrome.contextMenus.create({
            id: "translateFullPage",
            title: t("contextMenuTranslateEntirePage", "Translate Entire Page"),
            contexts: ["page", "selection"],
        });
    });
}

async function refreshLocalizedContextMenus(): Promise<void> {
    await initializeI18nFromStorage();
    createLocalizedContextMenus();
}

void initializeI18nFromStorage();

// Rate limit detection and retry helpers
function isRateLimitError(error: any): boolean {
    if (!error) return false;

    // Check HTTP status code
    const status = error.status || error.statusCode || error.code;
    if (status === 429 || status === "429") return true;

    // Check error message patterns
    const message = String(error.message || error.error || error || "").toLowerCase();
    if (message.includes("rate limit") || message.includes("rate_limit")) return true;
    if (message.includes("too many requests")) return true;
    if (message.includes("quota exceeded")) return true;
    if (message.includes("tokens per minute")) return true;
    if (message.includes("requests per minute")) return true;
    if (message.includes("tpm") || message.includes("rpm")) return true;

    // Check nested error (AI SDK wraps errors)
    if (error.cause && isRateLimitError(error.cause)) return true;
    if (error.lastError && isRateLimitError(error.lastError)) return true;

    return false;
}

function parseRetryAfterHint(error: any): number | null {
    const message = String(error?.message || error || "");

    // Parse "try again in X.XXs" or "try again in X seconds"
    const match = message.match(/try again in (\d+(?:\.\d+)?)\s*s/i);
    if (match) {
        const seconds = parseFloat(match[1]);
        if (!isNaN(seconds) && seconds > 0 && seconds < 300) {
            return Math.ceil(seconds * 1000);
        }
    }

    // Check Retry-After header value if present
    const retryAfter = error?.headers?.["retry-after"] || error?.retryAfter;
    if (retryAfter) {
        const seconds = parseFloat(retryAfter);
        if (!isNaN(seconds) && seconds > 0 && seconds < 300) {
            return Math.ceil(seconds * 1000);
        }
    }

    return null;
}

function calculateBackoffDelay(attempt: number, hintMs: number | null): number {
    // If we have a hint from the API, use it (with small buffer)
    if (hintMs !== null) {
        return Math.min(hintMs + 500, RATE_LIMIT_MAX_DELAY_MS);
    }

    // Exponential backoff with jitter
    const baseDelay =
        RATE_LIMIT_BASE_DELAY_MS * Math.pow(RATE_LIMIT_BACKOFF_MULTIPLIER, attempt);
    const jitter = Math.random() * 0.3 * baseDelay; // 0-30% jitter
    return Math.min(baseDelay + jitter, RATE_LIMIT_MAX_DELAY_MS);
}

function isAbortError(error: any): boolean {
    return (
        error?.name === "AbortError" ||
        error?.code === "ABORT_ERR" ||
        error?.cancelled === true
    );
}

function createAbortError(): Error {
    return Object.assign(new Error("Translation cancelled."), {
        name: "AbortError",
        cancelled: true,
    });
}

function throwIfAborted(signal?: AbortSignal | null): void {
    if (signal?.aborted) {
        throw createAbortError();
    }
}

async function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
    throwIfAborted(signal);
    return new Promise((resolve, reject) => {
        const timeoutId = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timeoutId);
            reject(createAbortError());
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

async function withRateLimitRetry<T>(
    fn: () => Promise<T>,
    context: string = "API call",
    signal?: AbortSignal | null,
): Promise<T> {
    let lastError: any;

    for (let attempt = 0; attempt <= RATE_LIMIT_MAX_RETRIES; attempt++) {
        throwIfAborted(signal);
        try {
            return await fn();
        } catch (error) {
            lastError = error;

            if (isAbortError(error) || signal?.aborted) {
                throw error;
            }

            if (!isRateLimitError(error)) {
                // Not a rate limit error, don't retry
                throw error;
            }

            if (attempt === RATE_LIMIT_MAX_RETRIES) {
                // Exhausted all retries
                console.error(
                    `${context}: Rate limit exhausted after ${attempt + 1} attempts`,
                );
                throw error;
            }

            const hintMs = parseRetryAfterHint(error);
            const delayMs = calculateBackoffDelay(attempt, hintMs);

            console.warn(
                `${context}: Rate limit hit (attempt ${attempt + 1}/${RATE_LIMIT_MAX_RETRIES + 1}), ` +
                    `retrying in ${Math.round(delayMs / 1000)}s...`,
            );

            await sleep(delayMs, signal);
        }
    }

    throw lastError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractTextParts(value: unknown): string[] {
    if (typeof value === "string") {
        return [value];
    }

    if (Array.isArray(value)) {
        return value.flatMap(extractTextParts);
    }

    if (!isRecord(value)) {
        return [];
    }

    const parts: string[] = [];
    parts.push(...extractTextParts(value.text));
    parts.push(...extractTextParts(value.content));
    return parts;
}

function pickFirstUsableTranslation(provider: Provider, candidates: string[]): string {
    for (const candidate of candidates) {
        if (!candidate || candidate.trim() === "") {
            continue;
        }

        const cleaned = shouldStripProviderReasoning(provider)
            ? stripThinkBlocks(candidate)
            : candidate;

        if (cleaned && cleaned.trim() !== "") {
            return cleaned.trim();
        }
    }

    return "";
}

function extractFallbackTranslationFromResponseBody(
    responseBody: unknown,
    provider: Provider,
): string {
    if (!isRecord(responseBody)) {
        return "";
    }

    const candidates: string[] = [];

    const outputText = extractTextParts(responseBody.output_text);
    if (outputText.length > 0) {
        candidates.push(...outputText);
    }

    const choicesValue = responseBody.choices;
    if (Array.isArray(choicesValue)) {
        for (const choiceValue of choicesValue) {
            if (!isRecord(choiceValue)) {
                continue;
            }

            const message = isRecord(choiceValue.message) ? choiceValue.message : null;
            if (!message) {
                continue;
            }

            candidates.push(...extractTextParts(message.content));

            // If the provider emits think-tagged reasoning in non-standard fields,
            // recover only the final answer section after stripping think blocks.
            const reasoningContentParts = extractTextParts(message.reasoning_content);
            if (reasoningContentParts.length > 0) {
                const reasoningCandidate = reasoningContentParts.join("\n");
                if (/<\/?think\b/i.test(reasoningCandidate)) {
                    candidates.push(reasoningCandidate);
                }
            }
        }
    }

    return pickFirstUsableTranslation(provider, candidates);
}

function extractThinkTaggedFallback(provider: Provider, text: string): string {
    if (!shouldStripProviderReasoning(provider) || !/<\/?think\b/i.test(text)) {
        return "";
    }

    return pickFirstUsableTranslation(provider, [text]);
}

function parseProviderErrorDetail(value: unknown): string | null {
    if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed ? trimmed : null;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            const nested = parseProviderErrorDetail(item);
            if (nested) {
                return nested;
            }
        }
        return null;
    }

    if (!isRecord(value)) {
        return null;
    }

    const directKeys = [
        "message",
        "detail",
        "description",
        "error_description",
        "reason",
    ];
    for (const key of directKeys) {
        const nested = parseProviderErrorDetail(value[key]);
        if (nested) {
            return nested;
        }
    }

    if (value.error !== undefined) {
        const nested = parseProviderErrorDetail(value.error);
        if (nested) {
            return nested;
        }
    }

    if (value.errors !== undefined) {
        const nested = parseProviderErrorDetail(value.errors);
        if (nested) {
            return nested;
        }
    }

    return null;
}

function truncateLogString(value: string, maxLength: number = 800): string {
    if (value.length <= maxLength) {
        return value;
    }

    return `${value.slice(0, maxLength)}…`;
}

function safeStringifyForDebug(value: unknown, maxLength: number = 1500): string {
    if (value === undefined) {
        return "";
    }

    try {
        return truncateLogString(JSON.stringify(value, null, 2), maxLength);
    } catch {
        return truncateLogString(String(value), maxLength);
    }
}

function getTranslationErrorMessage(error: unknown): string {
    const rawMessage = (error as any)?.message;
    if (typeof rawMessage === "string" && rawMessage.trim() !== "") {
        return t("contentTranslationErrorPrefix", "Translation error: $1", rawMessage);
    }

    return t("contentTranslationErrorUnknown", "Translation error: Unknown error");
}

/** Shows or updates the selection popup in the frame the request came from. */
function displayTranslation(
    { tabId, frameId }: TranslationTarget,
    message: Omit<DisplayTranslationMessage, "action">,
): void {
    chrome.tabs.sendMessage(
        tabId,
        { action: "displayTranslation", ...message } satisfies DisplayTranslationMessage,
        { frameId },
        () => {
            const error = chrome.runtime.lastError;
            if (error && !isMissingReceiverError(error)) {
                console.warn(
                    `Could not show the translation in tab ${tabId}: ${error.message}`,
                );
            }
        },
    );
}

function displayRequestUpdate(
    request: SelectedTextTranslationRequest,
    message: Omit<DisplayTranslationMessage, "action" | "requestId">,
): void {
    displayTranslation(request, {
        requestId: request.requestId,
        detectedLanguageName: request.detectedLanguageName || undefined,
        targetLanguageName: request.targetLanguageName || undefined,
        ...message,
    });
}

function buildDebugErrorDetails(
    error: unknown,
    context: string,
    meta: Record<string, unknown> = {},
): string {
    const e = error as any;
    const lines: string[] = [`Context: ${context}`];

    const filteredMeta = Object.fromEntries(
        Object.entries(meta).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(filteredMeta).length > 0) {
        lines.push(`Meta: ${safeStringifyForDebug(filteredMeta, 700)}`);
    }

    if (e?.name) {
        lines.push(`Name: ${String(e.name)}`);
    }

    if (e?.message) {
        lines.push(`Message: ${String(e.message)}`);
    } else {
        lines.push(`Message: ${String(error || "Unknown error")}`);
    }

    if (e?.cause !== undefined) {
        const cause = e.cause;
        if (cause instanceof Error) {
            if (cause.name) {
                lines.push(`Cause Name: ${cause.name}`);
            }
            lines.push(`Cause Message: ${cause.message}`);
            if (cause.stack) {
                lines.push(
                    `Cause Stack: ${truncateLogString(String(cause.stack), 1000)}`,
                );
            }
        } else {
            lines.push(`Cause: ${safeStringifyForDebug(cause, 1200)}`);
        }
    }

    if (e?.stack) {
        lines.push(`Stack: ${truncateLogString(String(e.stack), 1500)}`);
    }

    return truncateLogString(lines.join("\n"), 3500);
}

function summarizeApiError(error: unknown): {
    userMessage: string;
    debug: {
        name?: string;
        message: string;
        statusCode?: number;
        isRetryable?: boolean;
        data?: unknown;
        responseBody?: unknown;
    };
} {
    const e = error as any;
    const statusCode =
        typeof e?.statusCode === "number"
            ? e.statusCode
            : typeof e?.status === "number"
              ? e.status
              : undefined;

    const baseMessage = String(e?.message || error || "Unknown error");
    const dataDetail = parseProviderErrorDetail(e?.data);

    let parsedResponseBody: unknown = undefined;
    if (typeof e?.responseBody === "string" && e.responseBody.trim() !== "") {
        try {
            parsedResponseBody = JSON.parse(e.responseBody);
        } catch {
            parsedResponseBody = truncateLogString(e.responseBody);
        }
    } else if (e?.responseBody !== undefined) {
        parsedResponseBody = e.responseBody;
    }

    const responseDetail = parseProviderErrorDetail(parsedResponseBody);
    const detail = dataDetail || responseDetail || null;

    const detailParts: string[] = [];
    if (statusCode !== undefined) {
        detailParts.push(`status ${statusCode}`);
    }
    // Providers often repeat the SDK message in the response body.
    if (detail && detail !== baseMessage) {
        detailParts.push(detail);
    }

    const userMessage =
        detailParts.length > 0
            ? `${baseMessage} (${detailParts.join("; ")})`
            : baseMessage;

    return {
        userMessage,
        debug: {
            name: e?.name,
            message: baseMessage,
            statusCode,
            isRetryable: typeof e?.isRetryable === "boolean" ? e.isRetryable : undefined,
            data: e?.data,
            responseBody: parsedResponseBody,
        },
    };
}

function startStreamKeepAlive(): ReturnType<typeof setInterval> {
    return setInterval(() => {
        chrome.runtime.getPlatformInfo(() => {});
    }, STREAM_KEEP_ALIVE_INTERVAL_MS);
}

function closeStream(streamState: StreamState): void {
    if (streamState.throttleTimer) {
        clearTimeout(streamState.throttleTimer);
        streamState.throttleTimer = null;
    }
    clearInterval(streamState.keepAliveTimer);
    try {
        streamState.port.disconnect();
    } catch (error) {
        console.warn("Could not disconnect stream port:", error);
    }
}

function cancelActiveStream(tabId: number, requestId: string | null = null): void {
    const existing = activeStreams.get(tabId);
    if (!existing || (requestId && existing.request.requestId !== requestId)) {
        return;
    }

    existing.controller.abort();
    closeStream(existing);
    activeStreams.delete(tabId);
}

function sendStreamUpdate({ port, request }: StreamState, text: string): void {
    try {
        port.postMessage(
            createStreamTranslationUpdateMessage({
                requestId: request.requestId,
                text,
                detectedLanguageName: request.detectedLanguageName,
                targetLanguageName: request.targetLanguageName,
            }),
        );
    } catch (error) {
        console.warn("Failed to post stream update:", error);
    }
}

/**
 * Sends at most one update per throttle interval. `render` runs only when the
 * update is sent, because it processes the whole translation received so far.
 */
function scheduleStreamUpdate(streamState: StreamState, render: () => string): void {
    if (streamState.throttleTimer) {
        return;
    }

    streamState.throttleTimer = setTimeout(() => {
        streamState.throttleTimer = null;
        const text = render();
        if (text) {
            sendStreamUpdate(streamState, text);
        }
    }, STREAM_UPDATE_THROTTLE_MS);
}

function isMissingReceiverError(error: unknown): boolean {
    return String((error as { message?: string } | null)?.message).includes(
        "Receiving end does not exist",
    );
}

/**
 * Sends a message to a frame's content script. Pages opened before the
 * extension was installed have none, so it is injected if nothing answers.
 */
async function sendToContentScript(
    { tabId, frameId }: TranslationTarget,
    message: BackgroundToContentMessage,
): Promise<MessageResponse | undefined> {
    const send = () =>
        chrome.tabs.sendMessage<BackgroundToContentMessage, MessageResponse | undefined>(
            tabId,
            message,
            { frameId },
        );

    try {
        return await send();
    } catch (error) {
        if (!isMissingReceiverError(error)) {
            throw error;
        }
    }

    const target = { tabId, frameIds: [frameId] };
    await chrome.scripting.executeScript({
        target,
        files: ["purify.min.js", "content.js"],
    });
    await chrome.scripting.insertCSS({ target, files: ["styles.css"] });
    // Gives the new content script time to load its settings.
    await sleep(100);
    return send();
}

function estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / CHARS_PER_TOKEN_ESTIMATE);
}

function batchHTMLUnits(units: HTMLUnit[]): HTMLUnit[][] {
    const batches: HTMLUnit[][] = [];
    let currentBatch: HTMLUnit[] = [];
    let currentTokens = 0;
    const separatorTokens = estimateTokens(HTML_UNIT_SEPARATOR);

    for (const unit of units) {
        const unitTokens = estimateTokens(unit.html);

        if (unitTokens > MAX_BATCH_INPUT_TOKENS) {
            if (currentBatch.length > 0) {
                batches.push(currentBatch);
                currentBatch = [];
                currentTokens = 0;
            }
            batches.push([unit]);
            continue;
        }

        const additionalTokens =
            currentBatch.length > 0 ? unitTokens + separatorTokens : unitTokens;

        if (
            currentBatch.length > 0 &&
            (currentTokens + additionalTokens > MAX_BATCH_INPUT_TOKENS ||
                currentBatch.length >= MAX_BATCH_UNITS)
        ) {
            batches.push(currentBatch);
            currentBatch = [unit];
            currentTokens = unitTokens;
        } else {
            currentBatch.push(unit);
            currentTokens += additionalTokens;
        }
    }

    if (currentBatch.length > 0) {
        batches.push(currentBatch);
    }

    return batches;
}

async function translateHTMLBatch(
    batch: HTMLUnit[],
    settings: EffectiveProviderSettings,
    isRetry: boolean = false,
    signal?: AbortSignal | null,
): Promise<HTMLTranslationResult[]> {
    throwIfAborted(signal);
    const { apiKey, apiEndpoint, apiType, modelName, translationInstructions } = settings;

    const combinedInput = batch.map((u) => u.html).join(HTML_UNIT_SEPARATOR);

    const systemPrompt = isRetry
        ? HTML_PRESERVING_STRICT_PROMPT
        : HTML_PRESERVING_SYSTEM_PROMPT;

    let userPrompt: string;
    if (batch.length === 1) {
        userPrompt =
            `${translationInstructions}\n\n` +
            `Translate the following HTML snippet. Preserve all HTML tags and attributes exactly.\n\n` +
            combinedInput;
    } else {
        userPrompt =
            `${translationInstructions}\n\n` +
            `Translate each of the following ${batch.length} HTML snippets. ` +
            `They are separated by "${HTML_UNIT_SEPARATOR.trim()}". ` +
            `Preserve all HTML tags and attributes exactly. ` +
            `Return the translations separated by the same marker.\n\n` +
            combinedInput;
    }

    const model = resolveProviderModel(apiType, apiKey, apiEndpoint, modelName);

    const result = await withRateLimitRetry(
        () =>
            generateText({
                model,
                ...(settings.reasoning ? { reasoning: settings.reasoning } : {}),
                system: systemPrompt,
                prompt: userPrompt,
                abortSignal: signal || undefined,
            }),
        `translateHTMLBatch (${batch.length} units)`,
        signal,
    );

    let outputText = result.text || "";

    if (shouldStripProviderReasoning(apiType)) {
        outputText = stripThinkBlocks(outputText);
    }

    const outputParts = outputText.split(HTML_UNIT_SEPARATOR.trim());

    if (outputParts.length !== batch.length) {
        const error = new Error(
            `translateHTMLBatch: output parts (${outputParts.length}) != batch size (${batch.length})`,
        );
        (error as any).code = "OUTPUT_PARTS_MISMATCH";
        throw error;
    }

    const results: HTMLTranslationResult[] = [];
    for (let i = 0; i < batch.length; i++) {
        const rawPart = outputParts[i];
        if (typeof rawPart !== "string") {
            results.push({
                id: batch[i].id,
                translatedHtml: "",
                error: "Missing translation output",
            });
            continue;
        }

        const translatedHtml = rawPart.trim();
        if (!translatedHtml) {
            results.push({
                id: batch[i].id,
                translatedHtml: "",
                error: "Empty translation output",
            });
            continue;
        }

        results.push({
            id: batch[i].id,
            translatedHtml,
        });
    }

    return results;
}

async function translateHTMLUnits(
    units: HTMLUnit[],
    targetLanguage: string | null = null,
    onBatchResults: OnBatchResultsCallback | null = null,
    signal?: AbortSignal | null,
): Promise<HTMLTranslationResult[]> {
    throwIfAborted(signal);
    if (!units || units.length === 0) {
        return [];
    }

    const profile = resolveTranslationProfile(
        await getStorage(TRANSLATION_STORAGE_KEYS),
        { targetLanguage },
    );
    setDebugMode(profile.debugMode);
    const settings = profile.provider;

    if (!hasUsableProviderSettings(settings)) {
        throw new Error(
            "API Key or Endpoint not set. Please configure in extension settings.",
        );
    }

    // Redact sensitive data in each HTML unit before sending to the API.
    const redactionMode = profile.redactionMode;
    const restoreByUnitId = new Map<
        string | number,
        (translatedHtml: string) => string
    >();
    for (const unit of units) {
        const prepared = prepareTranslationInput(unit.html, redactionMode);
        unit.html = prepared.text;
        restoreByUnitId.set(unit.id, prepared.restoreTranslatedOutput);
    }

    const batches = batchHTMLUnits(units);
    const totalBatches = batches.length;
    debugLog(`translateHTMLUnits: ${units.length} units in ${totalBatches} batches`);

    const reportBatchResults = (
        batchResults: HTMLTranslationResult[],
        meta: BatchMeta | undefined,
    ) => {
        if (typeof onBatchResults !== "function") {
            return;
        }
        if (!Array.isArray(batchResults) || batchResults.length === 0) {
            return;
        }
        try {
            onBatchResults(batchResults, meta);
        } catch (error) {
            console.warn("translateHTMLUnits: onBatchResults failed:", error);
        }
    };

    const buildBatchMeta = (
        batchIndex: number,
        batchCount: number,
        batch: HTMLUnit[],
        subBatchIndex: number | null = null,
    ): BatchMeta => {
        const meta: BatchMeta = {
            batchIndex,
            batchCount,
            batchSize: batch.length,
        };
        if (subBatchIndex !== null) {
            meta.subBatchIndex = subBatchIndex;
            meta.subBatchCount = 2;
            meta.subBatchSize = batch.length;
        }
        return meta;
    };

    const logBatchStart = (meta: BatchMeta) => {
        const subBatchLabel = meta.subBatchIndex
            ? ` part ${meta.subBatchIndex}/${meta.subBatchCount}`
            : "";
        debugLog(
            `translateHTMLUnits: starting batch ${meta.batchIndex}/${meta.batchCount}${subBatchLabel} (${meta.batchSize} units)`,
        );
    };

    const logBatchComplete = (meta: BatchMeta, batchErrors: number) => {
        const subBatchLabel = meta.subBatchIndex
            ? ` part ${meta.subBatchIndex}/${meta.subBatchCount}`
            : "";
        debugLog(
            `translateHTMLUnits: completed batch ${meta.batchIndex}/${meta.batchCount}${subBatchLabel} (${batchErrors} errors)`,
        );
    };

    const shouldSplitBatch = (error: any): boolean =>
        error?.code === "OUTPUT_PARTS_MISMATCH";

    const restoreBatchResults = (
        results: HTMLTranslationResult[],
    ): HTMLTranslationResult[] =>
        results.map((result) => {
            if (result.error || !result.translatedHtml) {
                return result;
            }
            const restoreTranslatedOutput = restoreByUnitId.get(result.id);
            if (!restoreTranslatedOutput) {
                return result;
            }
            return {
                ...result,
                translatedHtml: restoreTranslatedOutput(result.translatedHtml),
            };
        });

    const translateBatchWithFallback = async (
        batch: HTMLUnit[],
        batchIndex: number,
        batchCount: number,
        subBatchIndex: number | null = null,
    ): Promise<HTMLTranslationResult[]> => {
        throwIfAborted(signal);
        const meta = buildBatchMeta(batchIndex, batchCount, batch, subBatchIndex);
        logBatchStart(meta);
        try {
            const results = restoreBatchResults(
                await translateHTMLBatch(batch, settings, false, signal),
            );
            const batchErrors = results.filter((result) => result.error).length;
            logBatchComplete(meta, batchErrors);
            reportBatchResults(results, meta);
            return results;
        } catch (error) {
            if (isAbortError(error) || signal?.aborted) {
                throw error;
            }
            console.error("translateHTMLBatch error:", error);
            try {
                const results = restoreBatchResults(
                    await translateHTMLBatch(batch, settings, true, signal),
                );
                const batchErrors = results.filter((result) => result.error).length;
                logBatchComplete(meta, batchErrors);
                reportBatchResults(results, meta);
                return results;
            } catch (retryError) {
                if (isAbortError(retryError) || signal?.aborted) {
                    throw retryError;
                }
                if (shouldSplitBatch(error) || shouldSplitBatch(retryError)) {
                    if (batch.length === 1) {
                        const errorMessage =
                            (retryError as any)?.message || (error as any)?.message;
                        const singleResult: HTMLTranslationResult = {
                            id: batch[0].id,
                            translatedHtml: "",
                            error: errorMessage || "Translation failed",
                        };
                        logBatchComplete(meta, 1);
                        reportBatchResults([singleResult], meta);
                        return [singleResult];
                    }
                    const midpoint = Math.ceil(batch.length / 2);
                    console.warn(
                        `translateHTMLUnits: splitting batch ${batchIndex}/${batchCount} due to output mismatch`,
                    );
                    const firstHalf = await translateBatchWithFallback(
                        batch.slice(0, midpoint),
                        batchIndex,
                        batchCount,
                        1,
                    );
                    const secondHalf = await translateBatchWithFallback(
                        batch.slice(midpoint),
                        batchIndex,
                        batchCount,
                        2,
                    );
                    return [...firstHalf, ...secondHalf];
                }

                const errorMessage =
                    (retryError as any)?.message ||
                    (error as any)?.message ||
                    "Translation failed";
                const fallbackResults = batch.map(
                    (unit): HTMLTranslationResult => ({
                        id: unit.id,
                        translatedHtml: "",
                        error: errorMessage,
                    }),
                );
                logBatchComplete(meta, fallbackResults.length);
                reportBatchResults(fallbackResults, meta);
                return fallbackResults;
            }
        }
    };

    const allResults: HTMLTranslationResult[] = [];
    for (let index = 0; index < batches.length; index++) {
        throwIfAborted(signal);
        const batch = batches[index];
        const batchIndex = index + 1;
        const batchResults = await translateBatchWithFallback(
            batch,
            batchIndex,
            totalBatches,
        );
        allResults.push(...batchResults);
    }

    return allResults;
}

/** AI SDK arguments shared by streaming and non-streaming selected-text requests. */
function buildSelectedTextCall({
    settings,
    textToTranslate,
}: SelectedTextTranslationRequest) {
    const modelName = resolveSelectedModelName(settings);
    const isInstruct = isInstructModelName(modelName);
    const buildPrompt = isInstruct ? buildInstructPrompt : buildStandardPrompt;
    return {
        model: resolveProviderModel(
            settings.apiType,
            settings.apiKey,
            settings.apiEndpoint,
            modelName,
        ),
        ...(settings.reasoning ? { reasoning: settings.reasoning } : {}),
        system: isInstruct ? INSTRUCT_SYSTEM_PROMPT : DEFAULT_SYSTEM_PROMPT,
        prompt: buildPrompt(settings.translationInstructions, textToTranslate),
    };
}

async function streamSelectedTranslation(
    request: SelectedTextTranslationRequest,
): Promise<string | null> {
    const { tabId, frameId, requestId, restoreTranslatedOutput } = request;
    const provider = request.settings.apiType;
    cancelActiveStream(tabId);

    const callOptions = buildSelectedTextCall(request);
    const controller = new AbortController();
    const port = chrome.tabs.connect(tabId, { name: STREAM_PORT_NAME, frameId });
    const streamState: StreamState = {
        request,
        controller,
        port,
        throttleTimer: null,
        keepAliveTimer: startStreamKeepAlive(),
    };

    activeStreams.set(tabId, streamState);

    port.onMessage.addListener((message: any) => {
        if (message?.action === "cancelStream" && message.requestId === requestId) {
            cancelActiveStream(tabId, requestId);
        }
    });

    port.onDisconnect.addListener(() => {
        cancelActiveStream(tabId, requestId);
    });

    try {
        const result = streamText({ ...callOptions, abortSignal: controller.signal });

        let translation = "";
        let reasoningText = "";
        const renderTranslation = () =>
            restoreTranslatedOutput(pickFirstUsableTranslation(provider, [translation]));

        for await (const part of result.fullStream) {
            if (part.type === "text-delta") {
                translation += part.text;
                scheduleStreamUpdate(streamState, renderTranslation);
            } else if (part.type === "reasoning-delta" && typeof part.text === "string") {
                reasoningText += part.text;
            }
        }

        // The AI SDK ends an aborted stream normally instead of throwing.
        if (controller.signal.aborted) {
            return null;
        }

        const finalText = pickFirstUsableTranslation(provider, [
            translation,
            extractThinkTaggedFallback(provider, reasoningText),
        ]);
        if (!finalText) {
            throw new Error("API returned no translation text.");
        }

        const restoredFinalText = restoreTranslatedOutput(finalText);
        sendStreamUpdate(streamState, restoredFinalText);
        return restoredFinalText;
    } catch (error) {
        if (controller.signal.aborted || (error as any)?.name === "AbortError") {
            return null;
        }
        const summary = summarizeApiError(error);
        console.error("AI SDK streaming translation error:", summary.debug);
        throw new Error(summary.userMessage, { cause: error as any });
    } finally {
        if (activeStreams.get(tabId) === streamState) {
            activeStreams.delete(tabId);
        }
        closeStream(streamState);
    }
}

async function translateSelectedText(
    request: SelectedTextTranslationRequest,
): Promise<string> {
    const provider = request.settings.apiType;
    const callOptions = buildSelectedTextCall(request);

    try {
        const result = await withRateLimitRetry(
            () => generateText(callOptions),
            "translateSelectedText",
        );

        const translation = pickFirstUsableTranslation(provider, [
            result.text || "",
            extractFallbackTranslationFromResponseBody(
                result.finalStep.response?.body,
                provider,
            ),
            extractThinkTaggedFallback(provider, result.finalStep.reasoningText || ""),
        ]);
        if (!translation) {
            throw new Error("API returned no translation text.");
        }

        return translation;
    } catch (error) {
        const summary = summarizeApiError(error);
        console.error("AI SDK translation error:", summary.debug);
        throw new Error(summary.userMessage, { cause: error as any });
    }
}

const selectedTextAdapters: SelectedTextTranslationAdapters = {
    notifyLoading: (request) =>
        displayRequestUpdate(request, {
            text: t("contentTranslating", "Translating..."),
            isLoading: true,
        }),
    notifySuccess: (request, text) => displayRequestUpdate(request, { text }),
    notifyError: (request, error, context, meta) => {
        console.error("Translation error:", error);
        const debugInfo = request.debugModeEnabled
            ? buildDebugErrorDetails(error, context, {
                  ...meta,
                  detectedLanguage: request.detectedLanguage || undefined,
                  targetLanguageLabel: request.targetLanguageName || undefined,
              })
            : undefined;
        debugError("Selected translation failed", {
            requestId: request.requestId,
            debugInfo,
        });
        displayRequestUpdate(request, {
            text: getTranslationErrorMessage(error),
            isError: true,
            debugInfo,
        });
    },
    stream: streamSelectedTranslation,
    translate: translateSelectedText,
};

/**
 * Translates selected HTML and shows the result in a popup. The selection
 * button passes the language it detected; the context menu has none.
 */
async function translateSelection(
    html: string,
    target: TranslationTarget,
    detected: DetectedLanguage | null = null,
): Promise<void> {
    // Ensure the fire-and-forget i18n initialization has settled before reading
    // the active locale.  Without this, the first request after an MV3
    // service-worker wake can resolve display names against the default "en"
    // locale instead of the user's chosen UI language.
    await ensureI18nReady();

    const profile = resolveTranslationProfile(
        await getStorage(TRANSLATION_STORAGE_KEYS),
        // The content script names the detected language in the interface
        // language, so the target has to be named the same way.
        { detected, locale: detected ? getActiveUILocale() : undefined },
    );
    setDebugMode(profile.debugMode);
    const settings = profile.provider;

    // Redact sensitive data before it reaches any provider API.
    const preparedInput = prepareTranslationInput(html, profile.redactionMode);
    const contextSuffix = detected ? "-detection" : "";
    const request: SelectedTextTranslationRequest = {
        ...target,
        requestId: createRequestId(),
        textToTranslate: preparedInput.text,
        settings,
        mode: profile.mode,
        debugModeEnabled: profile.debugMode,
        detectedLanguage: detected?.language ?? null,
        detectedLanguageName: detected?.languageName ?? null,
        targetLanguageName: profile.targetLanguageLabel,
        restoreTranslatedOutput: preparedInput.restoreTranslatedOutput,
        debugContexts: {
            nonStreaming: `selected-translation${contextSuffix}`,
            streaming: `selected-translation-stream${contextSuffix}`,
        },
    };

    debugLog("Translation request", {
        requestId: request.requestId,
        tabId: target.tabId,
        provider: settings.apiType,
        endpoint: settings.apiEndpoint,
        model: resolveSelectedModelName(settings),
        detectedLanguage: request.detectedLanguage,
        targetLanguageLabel: request.targetLanguageName,
        textLength: request.textToTranslate.length,
    });

    if (!hasUsableProviderSettings(settings)) {
        const text = t(
            "errorApiKeyOrEndpointNotSet",
            "Translation error: API key or endpoint not set. Add them in the extension settings.",
        );
        console.error(text);
        displayRequestUpdate(request, {
            text,
            isError: true,
            debugInfo: request.debugModeEnabled
                ? buildDebugErrorDetails(
                      new Error(text),
                      `settings-validation${contextSuffix}`,
                      {
                          tabId: target.tabId,
                          provider: settings.apiType,
                          endpointConfigured: Boolean(settings.apiEndpoint),
                          hasApiKey: Boolean(settings.apiKey),
                          detectedLanguage: request.detectedLanguage || undefined,
                          targetLanguageLabel: request.targetLanguageName,
                      },
                  )
                : undefined,
        });
        return;
    }

    await runSelectedTextTranslationRequest(request, selectedTextAdapters);
}

const messageListener: MessageListener = (message, sender, sendResponse) => {
    const request = message as ContentToBackgroundMessage;
    const tabId = sender.tab?.id;
    const frameId = sender.frameId ?? 0;

    switch (request.action) {
        case "cancelTranslation":
            if (tabId) {
                cancelActiveStream(tabId, request.requestId);
            }
            sendResponse({ status: "ok" });
            return undefined;

        case "loadLanguageDetector":
            if (!tabId) {
                sendResponse({ status: "error", message: "No sender tab ID" });
                return undefined;
            }
            chrome.scripting
                .executeScript({
                    target: { tabId, frameIds: [frameId] },
                    files: ["eld-bundle.js"],
                })
                .then(
                    () => sendResponse({ status: "ok" }),
                    (error) => {
                        console.error("Could not load the language detector:", error);
                        sendResponse({ status: "error", message: String(error) });
                    },
                );
            return true;

        case "translateSelectedHtmlWithDetection":
            if (!tabId) {
                sendResponse({ status: "error", message: "No sender tab ID" });
                return undefined;
            }
            if (!request.html) {
                sendResponse({ status: "error", message: "No HTML provided" });
                return undefined;
            }
            void translateSelection(
                request.html,
                { tabId, frameId },
                {
                    language: request.detectedLanguage ?? null,
                    languageName: request.detectedLanguageName ?? null,
                },
            );
            sendResponse({ status: "ok" });
            return undefined;
    }
};

const onConnect = (port: chrome.runtime.Port): void => {
    if (port.name !== HTML_TRANSLATION_PORT_NAME) {
        return;
    }

    let htmlTranslationAbortController: AbortController | null = null;
    let activeRequestId: string | null = null;

    const portMessageListener: PortMessageListener = (message, port) => {
        if (isCancelHTMLTranslationPortMessage(message)) {
            if (
                !message.requestId ||
                !activeRequestId ||
                message.requestId === activeRequestId
            ) {
                htmlTranslationAbortController?.abort();
            }
            return;
        }

        if (!isStartHTMLTranslationPortMessage(message)) {
            return;
        }

        const { units, targetLanguage, requestId } = message;

        const postResult = (
            payload: Omit<HtmlTranslationResultPortMessage, "action">,
        ) => {
            try {
                port.postMessage(createHtmlTranslationResultPortMessage(payload));
            } catch (error) {
                console.warn("Failed to post HTML translation update:", error);
            }
        };

        if (units.length === 0) {
            postResult({
                requestId,
                error: "No units provided",
                done: true,
            });
            return;
        }

        htmlTranslationAbortController?.abort();
        htmlTranslationAbortController = new AbortController();
        activeRequestId = requestId;
        const signal = htmlTranslationAbortController.signal;

        const onBatchResults: OnBatchResultsCallback = (batchResults, meta) => {
            postResult({
                requestId,
                results: batchResults,
                batchIndex: meta?.batchIndex,
                batchCount: meta?.batchCount,
                batchSize: meta?.batchSize,
                subBatchIndex: meta?.subBatchIndex,
                subBatchCount: meta?.subBatchCount,
                subBatchSize: meta?.subBatchSize,
                done: false,
            });
        };

        translateHTMLUnits(units as HTMLUnit[], targetLanguage, onBatchResults, signal)
            .then(() => {
                postResult({
                    requestId,
                    done: true,
                });
            })
            .catch((error) => {
                const cancelled = isAbortError(error) || signal.aborted;
                postResult({
                    requestId,
                    error: cancelled
                        ? "Translation cancelled."
                        : (error as any)?.message || "Translation failed",
                    cancelled,
                    done: true,
                });
            })
            .finally(() => {
                if (activeRequestId === requestId) {
                    activeRequestId = null;
                    htmlTranslationAbortController = null;
                }
            });
    };

    port.onMessage.addListener(portMessageListener);
    port.onDisconnect.addListener(() => {
        htmlTranslationAbortController?.abort();
        htmlTranslationAbortController = null;
        activeRequestId = null;
    });
};

chrome.runtime.onInstalled.addListener(() => {
    getStorage([
        STORAGE_KEYS.SHOW_TRANSLATE_BUTTON_ON_SELECTION,
        STORAGE_KEYS.DEBUG_MODE,
        STORAGE_KEYS.UI_THEME,
        STORAGE_KEYS.UI_LANGUAGE,
    ]).then((result) => {
        if (typeof result.showTranslateButtonOnSelection !== "boolean") {
            chrome.storage.sync.set({
                [STORAGE_KEYS.SHOW_TRANSLATE_BUTTON_ON_SELECTION]: true,
            });
        }

        if (typeof result.debugMode !== "boolean") {
            chrome.storage.sync.set({
                [STORAGE_KEYS.DEBUG_MODE]: DEBUG_MODE_DEFAULT,
            });
        }

        if (
            result.uiTheme !== "light" &&
            result.uiTheme !== "dark" &&
            result.uiTheme !== "system"
        ) {
            chrome.storage.sync.set({
                [STORAGE_KEYS.UI_THEME]: UI_THEME_DEFAULT,
            });
        }

        if (typeof result.uiLanguage !== "string") {
            chrome.storage.sync.set({
                [STORAGE_KEYS.UI_LANGUAGE]: UI_LANGUAGE_DEFAULT,
            });
        }
    });

    void refreshLocalizedContextMenus();
});

chrome.runtime.onStartup?.addListener(() => {
    void refreshLocalizedContextMenus();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync" || !changes[UI_LANGUAGE_STORAGE_KEY]) {
        return;
    }

    void refreshLocalizedContextMenus();
});

chrome.runtime.onMessage.addListener(messageListener);
chrome.runtime.onConnect.addListener(onConnect);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const tabId = tab?.id;
    if (!tabId) {
        console.error("Cannot get tab ID.");
        return;
    }

    if (info.menuItemId === "translateFullPage") {
        // Target only the top frame. The content script runs in all_frames, so
        // an untargeted sendMessage would broadcast to every subframe — each
        // (including cross-origin ad/embed iframes) would independently spin up
        // its own translation run, batches, and loading indicator, multiplying
        // API cost and cluttering the UI.
        try {
            await sendToContentScript(
                { tabId, frameId: 0 },
                { action: "startElementTranslation" },
            );
        } catch (error) {
            console.error("Error starting full page translation:", error);
        }
        return;
    }

    if (info.menuItemId !== "translateSelectedText" || !info.selectionText) {
        return;
    }

    const target = { tabId, frameId: info.frameId ?? 0 };
    let response: MessageResponse | undefined;
    try {
        response = await sendToContentScript(target, { action: "extractSelectedHtml" });
    } catch (error) {
        console.error("Error getting selected HTML:", error);
        displayTranslation(target, {
            text: t(
                "errorCouldNotExtractSelectedContent",
                "Could not extract selected content",
            ),
            isError: true,
        });
        return;
    }

    if (response?.status === "blocked") {
        displayTranslation(target, {
            text: t(
                "errorSensitiveSelection",
                "Selections in password or payment fields are not translated.",
            ),
            isError: true,
        });
        return;
    }

    void translateSelection(response?.html || info.selectionText, target);
});

chrome.action.onClicked.addListener(() => {
    chrome.runtime.openOptionsPage();
});

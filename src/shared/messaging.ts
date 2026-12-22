export interface BaseMessage {
    action: string;
}

export interface MessageResponse {
    status?: string;
    message?: string;
    html?: string;
}

export type MessageSender = chrome.runtime.MessageSender;

export type SendResponse = (response?: MessageResponse) => void;

export type MessageListener = (
    request: unknown,
    sender: MessageSender,
    sendResponse: SendResponse,
) => void | true;

export type PortMessageListener = (message: unknown, port: chrome.runtime.Port) => void;

export interface DisplayTranslationMessage extends BaseMessage {
    action: "displayTranslation";
    text: string;
    requestId?: string;
    isStreaming?: boolean;
    isLoading?: boolean;
    isError?: boolean;
    debugInfo?: string;
    detectedLanguageName?: string;
    targetLanguageName?: string;
}

export interface ExtractSelectedHtmlMessage extends BaseMessage {
    action: "extractSelectedHtml";
}

export interface StartElementTranslationMessage extends BaseMessage {
    action: "startElementTranslation";
}

export interface CancelTranslationMessage extends BaseMessage {
    action: "cancelTranslation";
    requestId: string;
}

/** Asks the background to inject the language detector into the sending frame. */
export interface LoadLanguageDetectorMessage extends BaseMessage {
    action: "loadLanguageDetector";
}

export interface TranslateSelectedHtmlWithDetectionMessage extends BaseMessage {
    action: "translateSelectedHtmlWithDetection";
    html: string;
    detectedLanguage?: string;
    detectedLanguageName?: string;
}

export type BackgroundToContentMessage =
    | DisplayTranslationMessage
    | ExtractSelectedHtmlMessage
    | StartElementTranslationMessage;

export type ContentToBackgroundMessage =
    | CancelTranslationMessage
    | LoadLanguageDetectorMessage
    | TranslateSelectedHtmlWithDetectionMessage;

export interface StartHTMLTranslationPortMessage {
    action: "startHTMLTranslation";
    units: unknown[];
    targetLanguage: string | null;
    requestId: string;
}

export interface CancelHTMLTranslationPortMessage {
    action: "cancelHTMLTranslation";
    requestId?: string;
}

export interface HtmlTranslationResultPortMessage {
    action: "htmlTranslationResult";
    requestId?: string;
    error?: string;
    cancelled?: boolean;
    results?: unknown[];
    batchIndex?: number;
    batchCount?: number;
    batchSize?: number;
    subBatchIndex?: number;
    subBatchCount?: number;
    subBatchSize?: number;
    done?: boolean;
}

export { HTML_TRANSLATION_PORT_NAME, STREAM_PORT_NAME } from "./constants/settings";

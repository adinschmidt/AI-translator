import type { RedactionMode } from "./constants/settings";

/** Categories of sensitive data that can be detected and redacted. */
export type SensitiveDataType = "PHONE" | "SSN" | "SIN" | "EMAIL" | "CARD";

/** Result returned by redaction functions. */
export interface RedactionResult {
    redactedText: string;
    redactionCount: number;
    typesDetected: SensitiveDataType[];
}

export interface ProtectedHtmlAttributes {
    protectedHtml: string;
    /** Original values; the number in each placeholder is an index into this list. */
    attributeValues: string[];
}

// ---------------------------------------------------------------------------
// Regex patterns
// ---------------------------------------------------------------------------

/**
 * North American phone numbers:
 * (123) 456-7890, 123-456-7890, 123.456.7890, +1-123-456-7890, +1 123 456 7890
 *
 * Lookbehind/lookahead prevent matching digit-runs inside longer numbers or words.
 */
const NA_PHONE_REGEX =
    /(?<![0-9a-zA-Z])(?:\+?1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-][2-9]\d{2}[\s.-]\d{4}(?![0-9a-zA-Z])/g;

/**
 * International phone numbers that begin with a '+' country code:
 * +44 20 7946 0958, +91-98765-43210, +33 1 23 45 67 89
 *
 * Requires a leading '+' and 7-15 total digits (ITU-T E.164 max is 15).
 */
const INTL_PHONE_REGEX =
    /(?<![0-9a-zA-Z])\+\d{1,3}[\s.-]?\d(?:[\d\s.-]{5,13})\d(?![0-9a-zA-Z])/g;

/**
 * US Social Security Numbers (SSN):
 * 123-45-6789, 123 45 6789
 *
 * Requires at least one separator (dash or space) to avoid matching arbitrary
 * 9-digit numbers like product codes or reference IDs.  Alphanumeric
 * boundaries prevent matching within longer tokens.
 *
 * Excludes invalid area prefixes: 000, 666, 9xx (per IRS rules).
 * The 3-2-4 grouping distinguishes SSNs from SINs (3-3-3).
 */
const SSN_REGEX =
    /(?<![0-9a-zA-Z])(?!000|666|9\d\d)\d{3}([-\s])\d{2}\1\d{4}(?![0-9a-zA-Z])/g;

/**
 * Canadian Social Insurance Numbers (SIN):
 * 123-456-789, 123 456 789
 *
 * Requires separators to distinguish from SSNs and other 9-digit sequences.
 * Alphanumeric boundaries prevent matching within longer tokens.
 * The 3-3-3 grouping is canonical for SINs.
 */
const SIN_REGEX = /(?<![0-9a-zA-Z])\d{3}([-\s])\d{3}\1\d{3}(?![0-9a-zA-Z])/g;

/**
 * Email addresses.
 *
 * Intentionally simple — good enough for redaction without needing RFC 5321
 * compliance.  The negative lookbehind prevents matching partial strings that
 * are already part of a longer token.
 */
const EMAIL_REGEX =
    /(?<![0-9a-zA-Z._%+-])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?![0-9a-zA-Z])/g;

/**
 * Payment card numbers, unseparated or with one separator used throughout:
 * 4111 1111 1111 1111, 4111-1111-1111-1111, 4111111111111111, 3782 822463 10005
 *
 * Cards start with 2 to 6. The leading 2 needs a second digit of 2 to 7, which
 * keeps years such as "2019 2020 2021 2022" out. Matches must also pass
 * {@link hasValidLuhnChecksum}. The 16-digit pattern runs before the 19-digit
 * one so that a security code after the number does not hide it.
 */
const CARD_16_REGEX =
    /(?<![0-9a-zA-Z])(?:2[2-7]|[3-6]\d)\d{2}([^\S\r\n]|[-.\u2010-\u2015]|)\d{4}\1\d{4}\1\d{4}(?![0-9a-zA-Z])/g;
const CARD_19_REGEX =
    /(?<![0-9a-zA-Z])(?:2[2-7]|[3-6]\d)\d{2}([^\S\r\n]|[-.\u2010-\u2015]|)\d{4}\1\d{4}\1\d{4}\1\d{3}(?![0-9a-zA-Z])/g;
/** American Express (4-6-5) and Diners Club (4-6-4). */
const CARD_AMEX_DINERS_REGEX =
    /(?<![0-9a-zA-Z])3\d{3}([^\S\r\n]|[-.\u2010-\u2015]|)\d{6}\1\d{4,5}(?![0-9a-zA-Z])/g;

/** Checksum that every payment card number satisfies and 9 in 10 others fail. */
function hasValidLuhnChecksum(value: string): boolean {
    const digits = value.replace(/\D/g, "");
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
        const digit = Number(digits[digits.length - 1 - i]);
        const doubled = digit * 2;
        sum += i % 2 === 0 ? digit : doubled > 9 ? doubled - 9 : doubled;
    }
    return sum % 10 === 0;
}

// ---------------------------------------------------------------------------
// Pattern list – order matters: more-specific patterns first to avoid
// double-matching.  Each successive pattern runs against text that already had
// prior matches replaced, so overlaps are not possible.
// ---------------------------------------------------------------------------

const PATTERNS: ReadonlyArray<{
    regex: RegExp;
    type: SensitiveDataType;
    isValid?: (match: string) => boolean;
}> = [
    { regex: EMAIL_REGEX, type: "EMAIL" },
    { regex: CARD_16_REGEX, type: "CARD", isValid: hasValidLuhnChecksum },
    { regex: CARD_19_REGEX, type: "CARD", isValid: hasValidLuhnChecksum },
    { regex: CARD_AMEX_DINERS_REGEX, type: "CARD", isValid: hasValidLuhnChecksum },
    { regex: SSN_REGEX, type: "SSN" },
    { regex: SIN_REGEX, type: "SIN" },
    { regex: NA_PHONE_REGEX, type: "PHONE" },
    { regex: INTL_PHONE_REGEX, type: "PHONE" },
];

const ATTRIBUTE_PLACEHOLDER_REGEX = /__AI_TRANSLATOR_ATTR_(\d+)__/g;

// ---------------------------------------------------------------------------
// Core redaction functions
// ---------------------------------------------------------------------------

/**
 * Collect redaction counts/types into accumulators.
 */
function accumulateResult(
    result: RedactionResult,
    totalCount: { value: number },
    allTypes: Set<SensitiveDataType>,
): void {
    totalCount.value += result.redactionCount;
    for (const t of result.typesDetected) {
        allTypes.add(t);
    }
}

/**
 * Redact sensitive data from a plain-text string.
 *
 * Each match is replaced with `[REDACTED:TYPE]` (e.g. `[REDACTED:PHONE]`).
 * When `mode` is `"off"` the text is returned unchanged.
 */
export function redactSensitiveData(
    text: string,
    mode: RedactionMode = "auto",
): RedactionResult {
    if (mode === "off" || !text) {
        return { redactedText: text, redactionCount: 0, typesDetected: [] };
    }

    const typesDetected = new Set<SensitiveDataType>();
    let redactionCount = 0;
    // Serialized HTML spells non-breaking spaces as an entity, which would hide
    // the separators inside a number.
    let result = text.replaceAll("&nbsp;", "\u00A0");

    for (const { regex, type, isValid } of PATTERNS) {
        // Reset lastIndex — required for global regexes reused across calls.
        regex.lastIndex = 0;
        result = result.replace(regex, (match) => {
            if (isValid && !isValid(match)) {
                return match;
            }
            redactionCount++;
            typesDetected.add(type);
            return `[REDACTED:${type}]`;
        });
    }

    return {
        redactedText: result,
        redactionCount,
        typesDetected: Array.from(typesDetected),
    };
}

/**
 * Replace quoted HTML attribute values with opaque placeholders so sensitive
 * values never reach the translation provider.  The placeholders can be
 * restored later with {@link restoreHtmlAttributeValues}.
 *
 * This intentionally protects all quoted attribute values, not just a subset
 * like `href`/`title`, because they are not user-visible translation content.
 */
export function protectHtmlAttributeValues(html: string): ProtectedHtmlAttributes {
    if (!html || !html.includes("<")) {
        return {
            protectedHtml: html,
            attributeValues: [],
        };
    }

    const attributeValues: string[] = [];

    const protectedHtml = html.replace(/<[^>]*>/g, (tag) => {
        return tag.replace(/=("[^"]*"|'[^']*')/g, (_full, quoted: string) => {
            const quote = quoted[0];
            const index = attributeValues.push(quoted.slice(1, -1)) - 1;
            return `=${quote}__AI_TRANSLATOR_ATTR_${index}__${quote}`;
        });
    });

    return {
        protectedHtml,
        attributeValues,
    };
}

/**
 * Restore placeholders produced by {@link protectHtmlAttributeValues}.
 */
export function restoreHtmlAttributeValues(
    html: string,
    attributeValues: readonly string[],
): string {
    if (attributeValues.length === 0) {
        return html;
    }

    return html.replace(
        ATTRIBUTE_PLACEHOLDER_REGEX,
        (placeholder, index) => attributeValues[Number(index)] ?? placeholder,
    );
}

/**
 * Redact sensitive data from an HTML string while preserving tag structure.
 *
 * The function splits the input into alternating "tag" / "text" segments and
 * only applies redaction to text segments.  Tag segments (including attribute
 * values like `href`, `title`, `data-*`) are passed through unchanged here.
 * Attribute protection is handled separately via placeholder stripping so the
 * original values can be restored after translation without leaking them.
 */
export function redactSensitiveHTML(
    html: string,
    mode: RedactionMode = "auto",
): RedactionResult {
    if (mode === "off" || !html) {
        return { redactedText: html, redactionCount: 0, typesDetected: [] };
    }

    // Short-circuit: if there are no HTML tags, just redact as plain text.
    if (!html.includes("<")) {
        return redactSensitiveData(html, mode);
    }

    const totalCount = { value: 0 };
    const allTypes = new Set<SensitiveDataType>();

    // Match HTML tags (opening, closing, self-closing, comments).
    const TAG_REGEX = /<[^>]*>/g;
    let lastIndex = 0;
    const parts: string[] = [];
    let match: RegExpExecArray | null;

    while ((match = TAG_REGEX.exec(html)) !== null) {
        // Text segment before this tag
        if (match.index > lastIndex) {
            const textSegment = html.slice(lastIndex, match.index);
            const r = redactSensitiveData(textSegment, mode);
            parts.push(r.redactedText);
            accumulateResult(r, totalCount, allTypes);
        }
        // The tag itself — pass through unchanged (see JSDoc above).
        parts.push(match[0]);
        lastIndex = match.index + match[0].length;
    }

    // Trailing text after the last tag
    if (lastIndex < html.length) {
        const textSegment = html.slice(lastIndex);
        const r = redactSensitiveData(textSegment, mode);
        parts.push(r.redactedText);
        accumulateResult(r, totalCount, allTypes);
    }

    return {
        redactedText: parts.join(""),
        redactionCount: totalCount.value,
        typesDetected: Array.from(allTypes),
    };
}

// ---------------------------------------------------------------------------
// Sensitive form-field detection (content-script context)
// ---------------------------------------------------------------------------

const SENSITIVE_INPUT_TYPES = new Set(["password"]);

const SENSITIVE_AUTOCOMPLETE_VALUES = new Set([
    "current-password",
    "new-password",
    "cc-number",
    "cc-csc",
    "cc-exp",
    "cc-exp-month",
    "cc-exp-year",
    "cc-type",
]);

/**
 * Check whether any token in the element's `autocomplete` attribute matches
 * a known sensitive value.
 *
 * The `autocomplete` attribute can contain a space-separated list of tokens
 * (e.g. `"section-checkout cc-number"`).  Per the spec we need to check each
 * token individually, not require an exact match on the full string.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/autocomplete
 */
function hasAnySensitiveAutocompleteToken(element: Element): boolean {
    const raw = element.getAttribute("autocomplete");
    if (!raw) return false;

    const tokens = raw.toLowerCase().trim().split(/\s+/);
    return tokens.some((token) => SENSITIVE_AUTOCOMPLETE_VALUES.has(token));
}

/**
 * Returns `true` when the given element is a form field whose value the
 * browser considers sensitive (password inputs or inputs with
 * payment/credential autocomplete hints).
 */
function isSensitiveFormField(element: Element): boolean {
    if (
        !(element instanceof HTMLInputElement) &&
        !(element instanceof HTMLTextAreaElement)
    ) {
        return false;
    }

    if (element instanceof HTMLInputElement) {
        const inputType = (element.type || "").toLowerCase();
        if (SENSITIVE_INPUT_TYPES.has(inputType)) {
            return true;
        }
    }

    return hasAnySensitiveAutocompleteToken(element);
}

/**
 * Returns `true` while a sensitive field has focus. `Selection` does not expose
 * text selected inside a form field, so focus is the only sign of it.
 */
export function isSensitiveFieldFocused(): boolean {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) {
        element = element.shadowRoot.activeElement;
    }
    return element !== null && isSensitiveFormField(element);
}

export const SENSITIVE_FIELD_MASK = "****";

/** Replaces every filled-in sensitive field under `root` with a text mask. */
export function maskSensitiveFields(root: ParentNode): void {
    for (const field of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
    )) {
        if (field.value && isSensitiveFormField(field)) {
            field.replaceWith(` ${SENSITIVE_FIELD_MASK} `);
        }
    }
}

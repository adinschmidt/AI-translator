import type { LanguageModelCallOptions } from "ai";

export type ReasoningLevel = Exclude<
    LanguageModelCallOptions["reasoning"],
    "provider-default" | undefined
>;

const REASONING_LEVELS = [
    "none", "minimal", "low", "medium", "high", "xhigh",
] as const satisfies readonly ReasoningLevel[];

export function isReasoningLevel(value: unknown): value is ReasoningLevel {
    return REASONING_LEVELS.some((level) => level === value);
}

export const PROVIDERS = [
    "openai",
    "anthropic",
    "google",
    "groq",
    "grok",
    "openrouter",
    "cloudflare",
    "nanogpt",
    "deepseek",
    "mistral",
    "qwen",
    "cerebras",
    "ollama",
] as const;

export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_DISPLAY_NAMES: Record<Provider, string> = {
    openai: "OpenAI",
    anthropic: "Anthropic Claude",
    google: "Google Gemini",
    groq: "Groq",
    grok: "Grok (xAI)",
    openrouter: "OpenRouter",
    cloudflare: "Cloudflare AI Gateway",
    nanogpt: "NanoGPT",
    deepseek: "DeepSeek",
    mistral: "Mistral AI",
    qwen: "Qwen (Alibaba)",
    cerebras: "Cerebras",
    ollama: "Ollama (Local)",
};

export const CEREBRAS_SUPPORTED_MODELS = [
    "gpt-oss-120b",
    "qwen-3.8-27b",
] as const;

export const PROVIDER_DEFAULTS = {
    openai: {
        apiEndpoint: "https://api.openai.com/v1/chat/completions",
        modelName: "gpt-5.6-luna",
    },
    anthropic: {
        apiEndpoint: "https://api.anthropic.com/v1/messages",
        modelName: "claude-haiku-4-5",
    },
    google: {
        apiEndpoint: "https://generativelanguage.googleapis.com/v1beta",
        modelName: "gemini-3.5-flash-lite",
    },
    groq: {
        apiEndpoint: "https://api.groq.com/openai/v1/chat/completions",
        modelName: "openai/gpt-oss-120b",
    },
    grok: {
        apiEndpoint: "https://api.x.ai/v1/chat/completions",
        modelName: "grok-4.6",
    },
    openrouter: {
        apiEndpoint: "https://openrouter.ai/api/v1/chat/completions",
        modelName: "openrouter/auto",
    },
    cloudflare: {
        // Account-specific; built by buildCloudflareEndpoint().
        apiEndpoint: "",
        modelName: "openai/gpt-6-luna",
    },
    nanogpt: {
        apiEndpoint: "https://api.nano-gpt.com/api/v1/chat/completions",
        modelName: "openai/gpt-6-luna",
    },
    deepseek: {
        apiEndpoint: "https://api.deepseek.com/v1/chat/completions",
        modelName: "deepseek-flash",
    },
    mistral: {
        apiEndpoint: "https://api.mistral.ai/v1/chat/completions",
        modelName: "mistral-small-latest",
    },
    qwen: {
        apiEndpoint:
            "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
        modelName: "qwen3.8-flash",
    },
    cerebras: {
        apiEndpoint: "https://api.cerebras.ai/v1/chat/completions",
        modelName: "gpt-oss-120b",
    },
    ollama: {
        apiEndpoint: "http://localhost:11434",
        modelName: "qwen3.5:4b",
    },
} as const;

const PROVIDER_MODEL_ALIASES: Partial<Record<Provider, Record<string, string>>> = {
    groq: {
        "kimi-k2-instruct": "moonshotai/kimi-k2-instruct",
        "qwen3-32b": "qwen/qwen3-32b",
        "gpt-oss-120b": "openai/gpt-oss-120b",
        "gpt-oss-20b": "openai/gpt-oss-20b",
        compound: "groq/compound",
        "compound-mini": "groq/compound-mini",
    },
};

export type ProviderSettings = {
    apiKey: string;
    apiEndpoint: string;
    modelName: string;
    reasoningOverride?: boolean;
    reasoningLevel?: ReasoningLevel;
    translationInstructions?: string;
    apiType?: string;
};

export function isSupportedCerebrasModel(modelName: string): boolean {
    return (CEREBRAS_SUPPORTED_MODELS as readonly string[]).includes(modelName);
}

export function canonicalizeProviderModelName(
    provider: string,
    modelName: string,
): string {
    const normalizedModelName = modelName.trim();
    if (!normalizedModelName) {
        return normalizedModelName;
    }

    const aliases = PROVIDER_MODEL_ALIASES[provider as Provider];
    if (!aliases) {
        return normalizedModelName;
    }

    return aliases[normalizedModelName.toLowerCase()] || normalizedModelName;
}

export function resolveProviderDefaults(provider: string): ProviderSettings {
    const defaults = PROVIDER_DEFAULTS[provider as Provider] || {};
    return {
        apiKey: "",
        apiEndpoint: defaults.apiEndpoint || "",
        modelName: defaults.modelName || "",
        apiType: provider,
    };
}

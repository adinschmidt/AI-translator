import { describe, expect, test } from "bun:test";
import { generateText, streamText } from "ai";
import type { OpenAIProviderSettings } from "@ai-sdk/openai";
import { resolveProviderModel } from "./provider-model";
import { PROVIDER_DEFAULTS, type Provider, type ReasoningLevel } from "../shared/constants/providers";
import { buildCloudflareEndpoint, buildProviderModelsUrl, parseCloudflareAccountId } from "../shared/provider-behavior";
import { resolveTranslationProfile } from "../shared/translation-profile";

type ProviderFetch = NonNullable<OpenAIProviderSettings["fetch"]>;

async function captureRequest(provider: Provider, modelName: string, reasoning?: ReasoningLevel, streaming = false) {
    let request: Record<string, unknown> = {};
    const fetchMock = Object.assign(async (_url: Parameters<ProviderFetch>[0], init?: Parameters<ProviderFetch>[1]) => {
        request = JSON.parse(String(init?.body));
        if (streaming) {
            const chunk = (delta: object, finish_reason: string | null) => JSON.stringify({
                id: "test", object: "chat.completion.chunk", created: 1, model: modelName,
                choices: [{ index: 0, delta, finish_reason }],
            });
            return new Response(`data: ${chunk({ content: "Bonjour" }, null)}\n\ndata: ${chunk({}, "stop")}\n\ndata: [DONE]\n\n`, {
                headers: { "Content-Type": "text/event-stream" },
            });
        }
        return Response.json({
            id: "test", object: "chat.completion", created: 1, model: modelName,
            choices: [{ index: 0, message: { role: "assistant", content: "Bonjour" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        });
    }, { preconnect: globalThis.fetch.preconnect }) satisfies ProviderFetch;
    const model = resolveProviderModel(provider, "test-key", PROVIDER_DEFAULTS[provider].apiEndpoint, modelName, fetchMock);
    const options = { model, prompt: "Translate hello to French", reasoning, maxRetries: 0 };
    const result = streaming ? streamText(options) : await generateText(options);
    expect(await result.text).toBe("Bonjour");
    return request;
}

describe("translation provider requests", () => {
    test("recommended models send economical reasoning settings without output caps", async () => {
        for (const provider of ["openai", "nanogpt", "groq", "grok", "cerebras", "ollama"] as const) {
            const request = await captureRequest(provider, PROVIDER_DEFAULTS[provider].modelName);
            expect(request.reasoning_effort).toBe(["openai", "nanogpt", "ollama"].includes(provider) ? "none" : "low");
            expect(request.max_tokens).toBeUndefined();
            expect(request.max_completion_tokens).toBeUndefined();
        }
    });

    test("DeepSeek and Qwen serialize thinking toggles for both response modes", async () => {
        for (const streaming of [false, true]) {
            const deepseek = await captureRequest("deepseek", "deepseek-flash", undefined, streaming);
            expect(deepseek.thinking).toEqual({ type: "disabled" });
            expect(deepseek.reasoning_effort).toBeUndefined();
            const qwen = await captureRequest("qwen", "qwen3.8-flash", undefined, streaming);
            expect(qwen.enable_thinking).toBe(false);
            expect(qwen.reasoning_effort).toBeUndefined();
        }
        const deepseek = await captureRequest("deepseek", "deepseek-flash", "high");
        expect(deepseek.thinking).toEqual({ type: "enabled" });
        expect(deepseek.reasoning_effort).toBe("high");
        const qwen = await captureRequest("qwen", "qwen3.8-flash", "high");
        expect(qwen.enable_thinking).toBe(true);
        expect(qwen.reasoning_effort).toBeUndefined();
    });

    test("explicit overrides win and custom models keep provider defaults", async () => {
        const override = await captureRequest("grok", "grok-4.6", "high");
        expect(override.reasoning_effort).toBe("high");
        const custom = await captureRequest("openai", "custom-model");
        expect(custom.reasoning_effort).toBeUndefined();
    });

    test("OpenRouter caps automatic routing without restricting an explicit model", async () => {
        const auto = await captureRequest("openrouter", "openrouter/auto");
        expect(auto.provider).toEqual({ max_price: { prompt: 1, completion: 5 } });
        const selected = await captureRequest("openrouter", "anthropic/claude-sonnet-5");
        expect(selected.provider).toBeUndefined();
    });

    test("Cloudflare uses the account endpoint for Basic requests and model discovery", async () => {
        const apiEndpoint = buildCloudflareEndpoint(" abc123 ");
        expect(parseCloudflareAccountId(apiEndpoint)).toBe("abc123");
        const settings = resolveTranslationProfile({ apiType: "cloudflare", settingsMode: "basic", providerSettings: {
            cloudflare: { apiKey: "key", apiEndpoint, modelName: "" },
        } }).provider;

        let request: Request | undefined;
        const fetchMock = Object.assign(async (url: Parameters<ProviderFetch>[0], init?: Parameters<ProviderFetch>[1]) => {
            request = new Request(url, init);
            return Response.json({ choices: [{ index: 0, message: { role: "assistant", content: "Bonjour" }, finish_reason: "stop" }] });
        }, { preconnect: globalThis.fetch.preconnect }) satisfies ProviderFetch;
        const model = resolveProviderModel("cloudflare", settings.apiKey, settings.apiEndpoint, settings.modelName, fetchMock);
        await generateText({ model, prompt: "Translate hello to French", maxRetries: 0 });
        expect(request?.url).toBe("https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1/chat/completions");
        expect(request?.headers.get("authorization")).toBe("Bearer key");
        expect(request?.headers.get("cf-aig-gateway-id")).toBe("default");
        expect(await request?.json()).toMatchObject({ model: "openai/gpt-6-luna", reasoning_effort: "none" });

        expect(buildProviderModelsUrl(apiEndpoint, "cloudflare")).toBe(
            "https://api.cloudflare.com/client/v4/accounts/abc123/ai/models/search?format=openrouter",
        );
    });

    test("Basic requests use current defaults even with a saved older model", () => {
        const saved = { apiType: "openai" as const, basicTargetLanguage: "fr", providerSettings: {
            openai: { apiKey: "key", apiEndpoint: "https://example.com/v1", modelName: "gpt-5-mini" },
        } };
        const basic = resolveTranslationProfile({ ...saved, settingsMode: "basic" }).provider;
        expect(basic.modelName).toBe("gpt-5.6-luna");
        expect(basic.apiEndpoint).toBe(PROVIDER_DEFAULTS.openai.apiEndpoint);
        expect(basic.translationInstructions).toContain("French");
        expect(resolveTranslationProfile({ ...saved, settingsMode: "advanced" }).provider.modelName).toBe("gpt-5-mini");
    });
});

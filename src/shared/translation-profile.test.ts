import { describe, expect, test } from "bun:test";
import { protectHtmlAttributeValues, restoreHtmlAttributeValues } from "./sensitive";
import type { StorageGetResult } from "./storage";
import { resolveTranslationProfile } from "./translation-profile";

const advanced: StorageGetResult = {
    settingsMode: "advanced",
    basicTargetLanguage: "fr",
    advancedTargetLanguage: "es",
    extraInstructions: "Be formal.",
    apiType: "openai",
};

const instructions = (translationInstructions?: string) =>
    resolveTranslationProfile({
        ...advanced,
        providerSettings: {
            openai: { apiKey: "k", apiEndpoint: "", modelName: "", translationInstructions },
        },
    }).provider.translationInstructions;

describe("translation instructions without a detected language", () => {
    test("Advanced mode follows its target language and extra instructions", () => {
        expect(instructions()).toStartWith("Translate the following text to Spanish.");
        expect(instructions()).toEndWith("Additional instructions: Be formal.");
    });

    test("instructions generated for another language are ignored, custom ones are kept", () => {
        expect(instructions("Translate the following text to English. Keep it.")).toContain(
            "Spanish",
        );
        expect(instructions("Übersetze ins Deutsche.")).toBe("Übersetze ins Deutsche.");
    });

    test("Basic mode ignores Advanced mode's settings", () => {
        const { translationInstructions } = resolveTranslationProfile({
            ...advanced,
            settingsMode: "basic",
        }).provider;
        expect(translationInstructions).toContain("French");
        expect(translationInstructions).not.toContain("Be formal.");
    });
});

test("attribute values survive reordering and special characters", () => {
    const links = Array.from({ length: 12 }, (_, i) => `<a href="/$&/${i}" title='t${i}'>${i}</a>`);
    const { protectedHtml, attributeValues } = protectHtmlAttributeValues(links.join("|"));
    expect(protectedHtml).not.toContain("/$&/");
    const reordered = protectedHtml.split("|").reverse().join("|");
    expect(restoreHtmlAttributeValues(reordered, attributeValues)).toBe(
        [...links].reverse().join("|"),
    );
});

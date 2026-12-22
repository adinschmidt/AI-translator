import { expect, test } from "bun:test";
import { redactSensitiveHTML } from "./sensitive";

const redact = (html: string) => redactSensitiveHTML(html).redactedText;

test.each([
    ["Visa", "4111 1111 1111 1111"],
    ["Mastercard 2-series, dashes", "2223-0031-2200-3222"],
    ["Discover, unseparated", "6011111111111117"],
    ["American Express", "3782 822463 10005"],
    ["Diners Club", "3056 930902 5904"],
    ["UnionPay, 19 digits", "6205 5000 0000 0000 004"],
    ["non-breaking spaces", "4111&nbsp;1111&nbsp;1111&nbsp;1111"],
])("redacts a card number: %s", (_name, card) => {
    expect(redact(`<p>Card ${card}, thanks</p>`)).toBe("<p>Card [REDACTED:CARD], thanks</p>");
});

test("a security code after the card number does not hide it", () => {
    expect(redact("4111 1111 1111 1111 123")).toStartWith("[REDACTED:CARD]");
});

test.each([
    ["failed checksum", "4111 1111 1111 1112"],
    ["years", "2019 2020 2021 2022"],
    ["millisecond timestamp", "1734890000000"],
    ["ISBN", "9783161484100"],
    ["16 digits inside a longer number", "94111111111111111"],
])("keeps other long numbers: %s", (_name, text) => {
    expect(redact(text)).toBe(text);
});

test("redacts phone numbers written with non-breaking spaces", () => {
    expect(redact("Call 415&nbsp;555&nbsp;2671")).toBe("Call [REDACTED:PHONE]");
});

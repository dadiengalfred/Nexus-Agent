import { UpstreamError } from "@repo/http";
import { describe, expect, it, vi } from "vitest";
import { escapeHtml, TelegramClient } from "../src/telegram.ts";

const TOKEN = "123456:AAH-secret_Value";

describe("TelegramClient", () => {
  it("posts HTML to the configured chat once", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ ok: true, result: { message_id: 42 } })),
    );
    const client = new TelegramClient({ botToken: TOKEN, chatId: "-1001" }, { fetch: fetchImpl });

    await expect(client.sendHtml("<b>hi</b>")).resolves.toBe(42);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      chat_id: "-1001",
      text: "<b>hi</b>",
      parse_mode: "HTML",
    });
  });

  it("does not retry and keeps the token out of errors", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response('{"ok":false,"description":"Too Many Requests"}', { status: 429 }),
    );
    const client = new TelegramClient({ botToken: TOKEN, chatId: "-1001" }, { fetch: fetchImpl });

    const error = await client.sendHtml("x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error)).not.toContain("secret_Value");
    expect((error as UpstreamError).url).not.toContain("secret_Value");
  });
});

describe("escapeHtml", () => {
  it("neutralises markup in untrusted text", () => {
    expect(escapeHtml(`<a href="x">B&B</a>`)).toBe(`&lt;a href="x"&gt;B&amp;B&lt;/a&gt;`);
  });
});

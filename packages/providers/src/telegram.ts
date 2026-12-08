import { HttpClient, type HttpClientOptions, RateLimiter } from "@repo/http";
import { z } from "zod";

/** Telegram allows about 20 messages a minute into one group or channel. */
const CHANNEL_RPM = 20;
export const TELEGRAM_MAX_LENGTH = 4096;

const SendResult = z.object({
  ok: z.literal(true),
  result: z.object({ message_id: z.number() }),
});

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

/** Posts messages to one chat. The token lives in the URL path; @repo/http redacts it in errors. */
export class TelegramClient {
  readonly #http: HttpClient;
  readonly #chatId: string;

  constructor(config: TelegramConfig, overrides: Partial<HttpClientOptions> = {}) {
    this.#chatId = config.chatId;
    this.#http = new HttpClient({
      service: "telegram",
      baseUrl: `https://api.telegram.org/bot${config.botToken}/`,
      rateLimiter: new RateLimiter(CHANNEL_RPM),
      ...overrides,
    });
  }

  /** Sends HTML-formatted text. Never retried here: a retry after a timeout could post twice. */
  async sendHtml(html: string, signal?: AbortSignal): Promise<number> {
    const response = await this.#http.request({
      method: "POST",
      path: "sendMessage",
      body: {
        chat_id: this.#chatId,
        text: html.slice(0, TELEGRAM_MAX_LENGTH),
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      },
      schema: SendResult,
      retry: false,
      ...(signal && { signal }),
    });
    return response.result.message_id;
  }
}

/** Escapes text for Telegram's HTML parse mode. Use on everything not written by us. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

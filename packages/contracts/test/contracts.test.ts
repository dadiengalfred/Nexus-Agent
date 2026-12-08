import { describe, expect, it } from "vitest";
import { SolanaAddress } from "../src/index.ts";

describe("SolanaAddress", () => {
  it("accepts real mint addresses", () => {
    for (const address of [
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      "So11111111111111111111111111111111111111112",
    ]) {
      expect(SolanaAddress.safeParse(address).success).toBe(true);
    }
  });

  it("rejects non-base58 and wrong-length input", () => {
    for (const address of [
      "",
      "0xabc",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1O",
      "short",
      "x".repeat(45),
    ]) {
      expect(SolanaAddress.safeParse(address).success).toBe(false);
    }
  });
});

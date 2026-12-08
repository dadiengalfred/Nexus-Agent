import { llmEnvSchema, loadRootEnvFile, parseEnv } from "@repo/runtime";
import { z } from "zod";
import { LlmClient, parseToolArguments } from "../src/index.ts";

loadRootEnvFile();

if (!process.env.LLM_API_KEY || !process.env.LLM_MODEL) {
  console.log("llm: SKIPPED (set LLM_API_KEY and LLM_MODEL in .env to test)");
  process.exit(0);
}

const client = new LlmClient(parseEnv(llmEnvSchema, process.env));
const started = Date.now();
const result = await client.chat({
  messages: [
    { role: "system", content: "You call tools when they help answer." },
    { role: "user", content: "What is the price of SOL? Use the tool." },
  ],
  tools: [
    {
      name: "get_price",
      description: "Get the USD price of a CoinGecko coin id",
      parameters: {
        type: "object",
        properties: { coinId: { type: "string" } },
        required: ["coinId"],
      },
    },
  ],
  toolChoice: "auto",
  maxTokens: 200,
  temperature: 0,
});

const call = result.toolCalls[0];
const args = call && parseToolArguments(call, z.object({ coinId: z.string() }));
console.log(
  `llm: OK provider=${result.provider} model=${result.model} ${Date.now() - started}ms ` +
    `toolCall=${call ? `${call.name} ${args?.ok ? JSON.stringify(args.value) : "INVALID ARGS"}` : "NONE"}`,
);
if (!call) {
  console.log("llm: WARNING model did not call the tool; pick a model with reliable tool calling");
  process.exitCode = 1;
}

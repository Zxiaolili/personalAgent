import "dotenv/config";
import { serve } from "@hono/node-server";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChatService } from "./agent/chat-service.js";
import { effectiveMemoryDayMetaModel, loadConfig } from "./config.js";
import { createGatewayApp } from "./gateway/app.js";
import { AudioInputModule } from "./ingestion/modules/audio.js";
import { DiaryInputModule } from "./ingestion/modules/diary.js";
import { NoteInputModule } from "./ingestion/modules/note.js";
import { TranscriptTextInputModule } from "./ingestion/modules/transcript-text.js";
import { InputModuleRegistry } from "./ingestion/registry.js";
import { createDayMetaRunner } from "./memory/day-meta-runner.js";
import { runMemoryMetaIndex } from "./memory/memory-meta-index.js";
import { WorkspaceMarkdownStore } from "./memory/workspace-store.js";
import { OpenAIWhisperStt } from "./speech/openai-whisper-stt.js";
import { StubSpeechToText, UnavailableSpeechToText } from "./speech/stub-stt.js";

function isBailianCompatChatUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.includes("dashscope.aliyuncs.com") || url.includes("compatible-mode/v1");
}

function createSpeechToText(config: ReturnType<typeof loadConfig>) {
  if (!config.OPENAI_API_KEY) return new StubSpeechToText();

  const whisperModel = config.OPENAI_WHISPER_MODEL?.trim();
  const requireWhisperModel = (): string => {
    if (!whisperModel) {
      throw new Error(
        "启用服务端语音转写时请在 .env 设置 OPENAI_WHISPER_MODEL（须与转写接口提供方文档一致）"
      );
    }
    return whisperModel;
  };

  if (config.OPENAI_WHISPER_BASE_URL) {
    const key = config.OPENAI_WHISPER_API_KEY ?? config.OPENAI_API_KEY;
    return new OpenAIWhisperStt(key, config.OPENAI_WHISPER_BASE_URL, requireWhisperModel());
  }

  if (isBailianCompatChatUrl(config.OPENAI_BASE_URL)) {
    return new UnavailableSpeechToText(
      "服务端录音转写不可用：百炼 compatible-mode 无 OpenAI 语音接口。请使用网页「语音」Tab 里的浏览器语音转文字；或在 .env 配置 OPENAI_WHISPER_BASE_URL + OPENAI_WHISPER_API_KEY 后再用下方「服务端转写」。"
    );
  }

  return new OpenAIWhisperStt(
    config.OPENAI_API_KEY,
    config.OPENAI_BASE_URL,
    requireWhisperModel()
  );
}

async function main() {
  const config = loadConfig();
  const dataDir = path.resolve(config.DATA_DIR);
  const workspaceRoot = path.join(dataDir, "memory-workspace");
  const memory = new WorkspaceMarkdownStore(workspaceRoot);
  await memory.initWorkspace();
  await memory.migrateFromJsonlIfPresent(path.join(dataDir, "memories.jsonl"));

  const stt = createSpeechToText(config);

  const registry = new InputModuleRegistry();
  registry.register(new DiaryInputModule());
  registry.register(new NoteInputModule());
  registry.register(new TranscriptTextInputModule());
  registry.register(new AudioInputModule(stt));

  const daysOverviewMaxChars = config.MEMORY_DAYS_OVERVIEW_MAX_CHARS ?? 16_000;
  const chat = new ChatService(
    config.OPENAI_API_KEY,
    config.OPENAI_BASE_URL,
    config.OPENAI_CHAT_MODEL,
    (maxChars) => memory.readDaysMetaOverview?.(maxChars) ?? Promise.resolve(""),
    daysOverviewMaxChars,
    (maxChars) => memory.readMemoryBaseline?.(maxChars) ?? Promise.resolve(""),
    {
      temperature: config.OPENAI_CHAT_TEMPERATURE,
      frequencyPenalty: config.OPENAI_CHAT_FREQUENCY_PENALTY,
      presencePenalty: config.OPENAI_CHAT_PRESENCE_PENALTY,
      maxTokens: config.OPENAI_CHAT_MAX_TOKENS,
    },
    {
      enabled: config.OPENAI_CHAT_COMPRESS_HISTORY,
      keepMessages: config.OPENAI_CHAT_HISTORY_KEEP_MESSAGES,
      summaryMaxInputChars: config.OPENAI_CHAT_SUMMARY_MAX_INPUT_CHARS,
      summaryModel: config.OPENAI_CHAT_SUMMARY_MODEL,
    }
  );

  const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
  const dayMeta = createDayMetaRunner({
    workspaceRoot,
    apiKey: config.OPENAI_API_KEY,
    baseURL: config.OPENAI_BASE_URL,
    model: effectiveMemoryDayMetaModel(config),
  });
  const app = createGatewayApp({
    registry,
    memory,
    chat,
    publicDir,
    onDayMeta: (p) => {
      if (p.reason === "diary") dayMeta.notifyDiary(p.createdAt);
      else dayMeta.notifyChat(p.createdAt);
    },
  });

  serve({ fetch: app.fetch, port: config.PORT }, (info) => {
    const base = `http://127.0.0.1:${info.port}`;
    console.log(`Gateway ${base}`);
    console.log(`Web UI: ${base}/`);
    console.log(`Input modules: ${registry.list().map((m) => m.id).join(", ")}`);
    console.log(`Memory workspace: ${workspaceRoot}`);
  });

  if (config.MEMORY_META_INDEX_CRON) {
    const cron = (await import("node-cron")).default;
    cron.schedule(
      config.MEMORY_META_INDEX_CRON,
      () => {
        runMemoryMetaIndex(workspaceRoot)
          .then((s) => console.log("[memory-meta]", JSON.stringify(s)))
          .catch((e) => console.error("[memory-meta]", e));
      },
      { timezone: process.env.TZ || "UTC" }
    );
    console.log(
      `Memory meta index cron: ${config.MEMORY_META_INDEX_CRON} (TZ=${process.env.TZ || "UTC"})`
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

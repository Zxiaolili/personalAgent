import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import { parse, stringify } from "yaml";
import { dayKeyFromCreatedAt } from "./local-date-key.js";
import { indexDailyMarkdownFile } from "./memory-meta-index.js";
import { parseDailyFile, type ParsedMarkdownBlock } from "./parse-daily-md.js";

const DAY_SCHEMA_VERSION = 2;
const CORPUS_MAX = 14_000;
const DEBOUNCE_MS = 450;

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

function buildDiaryCorpus(blocks: ParsedMarkdownBlock[]): string {
  return blocks
    .filter((b) => b.kind === "diary")
    .map((b, i) => `【${i + 1}】${b.title ? `《${b.title}》` : ""}\n${b.content}`)
    .join("\n\n---\n\n")
    .slice(0, CORPUS_MAX);
}

function buildChatCorpus(blocks: ParsedMarkdownBlock[]): string {
  return blocks
    .filter((b) => b.kind === "chat")
    .map((b, i) => `【${i + 1}】${b.title ? `${b.title}\n` : ""}${b.content}`)
    .join("\n\n---\n\n")
    .slice(0, CORPUS_MAX);
}

async function llmSummarize(
  client: OpenAI,
  model: string,
  system: string,
  userCorpus: string
): Promise<string | null> {
  const trimmed = userCorpus.trim();
  if (!trimmed) return null;
  const res = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: trimmed.slice(0, CORPUS_MAX) },
    ],
    temperature: 0.35,
    max_tokens: 900,
  });
  const text = res.choices[0]?.message?.content?.trim();
  return text && text.length > 0 ? text : null;
}

const DIARY_SYSTEM = `你是记忆整理助手。根据用户当天多条日记原文，用中文输出简洁总结：
- 3～8 条短句或要点，可含情绪、事件、纠结与主题；
- 不要编造日记里没有的内容；
- 不要用「作为 AI」等套话，不要 Markdown 标题。`;

const CHAT_SYSTEM = `你是记忆整理助手。根据用户当天已保存的多轮「用户/助手」对话摘录，用中文输出总结：
- 3～10 条要点：用户在关心什么、讨论主题、助手给过的关键信息或建议；
- 不要编造摘录里没有的内容；
- 不要用「作为 AI」等套话，不要 Markdown 标题。`;

export interface DayMetaRunnerOptions {
  workspaceRoot: string;
  apiKey?: string;
  baseURL?: string;
  model: string;
  debounceMs?: number;
}

async function runDayMetaUpdate(
  opt: DayMetaRunnerOptions,
  dayKey: string,
  flags: { diary: boolean; chat: boolean }
): Promise<void> {
  const dayBasename = `${dayKey}.md`;
  await indexDailyMarkdownFile(opt.workspaceRoot, dayBasename);

  const mdPath = path.join(opt.workspaceRoot, "memory", dayBasename);
  const raw = await readFile(mdPath, "utf-8").catch(() => "");
  const fileHash = sha256Hex(raw);
  const blocks = parseDailyFile(raw, dayBasename);

  const daysDir = path.join(opt.workspaceRoot, "meta", "days");
  await mkdir(daysDir, { recursive: true });
  const dayYamlPath = path.join(daysDir, `${dayKey}.yaml`);

  let prev: Record<string, unknown> = {};
  try {
    const y = await readFile(dayYamlPath, "utf-8");
    prev = (parse(y) as Record<string, unknown>) ?? {};
  } catch {
    prev = {};
  }

  const now = new Date().toISOString();
  let diarySummary = typeof prev.diary_summary === "string" ? prev.diary_summary : "";
  let diaryUpdated =
    typeof prev.diary_summary_updated_at === "string" ? prev.diary_summary_updated_at : "";
  let chatSummary =
    typeof prev.chat_session_summary === "string" ? prev.chat_session_summary : "";
  let chatUpdated =
    typeof prev.chat_summary_updated_at === "string" ? prev.chat_summary_updated_at : "";

  const client =
    opt.apiKey && opt.apiKey.length > 0 ? new OpenAI({ apiKey: opt.apiKey, baseURL: opt.baseURL }) : null;

  if (flags.diary) {
    const corpus = buildDiaryCorpus(blocks);
    if (!corpus.trim()) {
      diarySummary = "（当日尚无日记条目）";
      diaryUpdated = now;
    } else if (client) {
      try {
        const s = await llmSummarize(client, opt.model, DIARY_SYSTEM, corpus);
        if (s) {
          diarySummary = s;
          diaryUpdated = now;
        }
      } catch (e) {
        console.error("[day-meta] diary LLM failed:", e);
      }
    }
  }

  if (flags.chat) {
    const corpus = buildChatCorpus(blocks);
    if (!corpus.trim()) {
      chatSummary = "（当日尚无已保存的对话摘录）";
      chatUpdated = now;
    } else if (client) {
      try {
        const s = await llmSummarize(client, opt.model, CHAT_SYSTEM, corpus);
        if (s) {
          chatSummary = s;
          chatUpdated = now;
        }
      } catch (e) {
        console.error("[day-meta] chat LLM failed:", e);
      }
    }
  }

  const doc: Record<string, unknown> = {
    schema_version: DAY_SCHEMA_VERSION,
    date: dayKey,
    source_file: `memory/${dayBasename}`,
    daily_file_sha256: fileHash,
    block_index_updated_at: now,
    diary_summary: diarySummary,
    diary_summary_updated_at: diaryUpdated,
    chat_session_summary: chatSummary,
    chat_summary_updated_at: chatUpdated,
  };

  await writeFile(
    dayYamlPath,
    stringify(doc, { lineWidth: 1024, sortMapEntries: true }) + "\n",
    "utf-8"
  );
}

/**
 * 日记上传、每轮对话写入记忆后触发：防抖合并后刷新当日块索引 + meta/days 总结。
 */
export function createDayMetaRunner(opt: DayMetaRunnerOptions) {
  const debounceMs = opt.debounceMs ?? DEBOUNCE_MS;
  type Entry = { diary: boolean; chat: boolean; timer?: ReturnType<typeof setTimeout> };
  const pending = new Map<string, Entry>();

  function arm(dayKey: string, entry: Entry) {
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      pending.delete(dayKey);
      const { diary, chat } = entry;
      void runDayMetaUpdate(opt, dayKey, { diary, chat }).catch((e) =>
        console.error("[day-meta]", dayKey, e)
      );
    }, debounceMs);
  }

  function schedule(dayKey: string, reason: "diary" | "chat") {
    let entry = pending.get(dayKey);
    if (!entry) {
      entry = { diary: false, chat: false };
      pending.set(dayKey, entry);
    }
    if (reason === "diary") entry.diary = true;
    else entry.chat = true;
    arm(dayKey, entry);
  }

  return {
    notifyDiary(createdAtIso: string) {
      schedule(dayKeyFromCreatedAt(createdAtIso), "diary");
    },
    notifyChat(createdAtIso: string) {
      schedule(dayKeyFromCreatedAt(createdAtIso), "chat");
    },
  };
}

import OpenAI, { APIError } from "openai";
import { isFillerOnlyUserMessage } from "./filler-detect.js";
import { shouldInvokeMemorySubAgent } from "./memory-trigger.js";
import { SYSTEM_MAIN_AGENT } from "./prompts.js";

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface ChatReplyOptions {
  /** 用户明确要求结合记忆，或希望更深检索时开启 */
  useMemory?: boolean;
}

export interface ChatReplyResult {
  text: string;
  /** 为 false 时不写入 chat 记忆（如纯语气词） */
  persistChatMemory: boolean;
}

const FILLER_REPLIES = [
  "在呢，想到啥就说～",
  "嗯，我听着呢。",
  "咋啦，慢慢捋也行。",
];

const MEMORY_DAYS_OVERVIEW_SECTION =
  "【按日记忆摘要索引（来自 meta/days；块级原文在 memory/*.md；请据当前对话自行取舍，勿编造）】";

const MEMORY_BASELINE_APPEND =
  "【附加：MEMORY.md 与今/昨日日笔记原文（按需引用；与摘要冲突时以原文为准）】";

const DEFAULT_CHAT_TEMPERATURE = 0.74;
const DEFAULT_FREQUENCY_PENALTY = 0.28;
const DEFAULT_PRESENCE_PENALTY = 0.06;
/** 与「简短重点」提示配合；可在 .env 用 OPENAI_CHAT_MAX_TOKENS 覆盖 */
const DEFAULT_CHAT_MAX_TOKENS = 520;

export interface ChatSamplingConfig {
  temperature?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  /** 主回复 max_tokens；未传则用 DEFAULT_CHAT_MAX_TOKENS */
  maxTokens?: number;
}

const DEFAULT_HISTORY_KEEP_MESSAGES = 12;
const DEFAULT_SUMMARY_MAX_INPUT_CHARS = 16_000;

export interface ChatHistoryCompressConfig {
  /** 默认 true */
  enabled?: boolean;
  /** 保留最近几条 user/assistant，默认 12 */
  keepMessages?: number;
  /** 摘要输入截断，默认 16000 */
  summaryMaxInputChars?: number;
  /** 摘要所用模型，默认与主模型相同 */
  summaryModel?: string;
}

export class ChatService {
  private client: OpenAI | null;
  private readonly fetchMemoryBaseline: (maxChars?: number) => Promise<string>;
  private readonly chatTemperature: number;
  private readonly chatFrequencyPenalty: number;
  private readonly chatPresencePenalty: number;
  private readonly chatMaxTokens: number;
  private readonly compressHistory: boolean;
  private readonly historyKeepMessages: number;
  private readonly summaryMaxInputChars: number;
  private readonly summaryModel: string;

  constructor(
    apiKey: string | undefined,
    baseURL: string | undefined,
    private readonly chatModel: string,
    private readonly fetchDaysMetaOverview: (maxChars: number) => Promise<string>,
    private readonly daysOverviewMaxChars: number,
    fetchMemoryBaseline?: (maxChars?: number) => Promise<string>,
    sampling?: ChatSamplingConfig,
    historyCompress?: ChatHistoryCompressConfig
  ) {
    this.client = apiKey ? new OpenAI({ apiKey, baseURL }) : null;
    this.fetchMemoryBaseline = fetchMemoryBaseline ?? ((_max) => Promise.resolve(""));
    this.chatTemperature = sampling?.temperature ?? DEFAULT_CHAT_TEMPERATURE;
    this.chatFrequencyPenalty = sampling?.frequencyPenalty ?? DEFAULT_FREQUENCY_PENALTY;
    this.chatPresencePenalty = sampling?.presencePenalty ?? DEFAULT_PRESENCE_PENALTY;
    this.chatMaxTokens = sampling?.maxTokens ?? DEFAULT_CHAT_MAX_TOKENS;
    this.compressHistory = historyCompress?.enabled ?? true;
    let keep = historyCompress?.keepMessages ?? DEFAULT_HISTORY_KEEP_MESSAGES;
    if (keep % 2 === 1) keep -= 1;
    this.historyKeepMessages = Math.max(2, Math.min(64, keep));
    this.summaryMaxInputChars =
      historyCompress?.summaryMaxInputChars ?? DEFAULT_SUMMARY_MAX_INPUT_CHARS;
    this.summaryModel = (historyCompress?.summaryModel ?? "").trim() || this.chatModel;
  }

  private onlyUserAssistant(history: ChatMessage[]): ChatMessage[] {
    return history.filter((m) => m.role === "user" || m.role === "assistant");
  }

  private splitHistoryForCompress(
    dialogue: ChatMessage[]
  ): { older: ChatMessage[]; tail: ChatMessage[] } | null {
    if (!this.compressHistory) return null;
    if (dialogue.length <= this.historyKeepMessages) return null;
    return {
      older: dialogue.slice(0, dialogue.length - this.historyKeepMessages),
      tail: dialogue.slice(-this.historyKeepMessages),
    };
  }

  /** 额外一次补全：把更早轮次压成要点，减轻主请求里套话复读与上下文长度 */
  private async summarizeOlderThread(older: ChatMessage[]): Promise<string> {
    if (!this.client || older.length === 0) return "";
    const lines = older
      .map((m) => (m.role === "user" ? `用户：${m.content}` : `助手：${m.content}`))
      .join("\n\n");
    const clipped = lines.slice(0, this.summaryMaxInputChars);
    const res = await this.client.chat.completions.create({
      model: this.summaryModel,
      messages: [
        {
          role: "system",
          content:
            "将以下多轮对话压缩为给后续对话用的中文记忆摘要。要求：8～18 条极短要点或短句；保留关键事实、情绪、未决问题与约定；勿编造；不要用「摘要：」等套话开头，不要对话体。",
        },
        { role: "user", content: clipped },
      ],
      temperature: 0.25,
      max_tokens: 700,
    });
    return res.choices[0]?.message?.content?.trim() ?? "";
  }

  async reply(history: ChatMessage[], options?: ChatReplyOptions): Promise<ChatReplyResult> {
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    const lastUserContent = lastUser?.content ?? "";
    if (isFillerOnlyUserMessage(lastUserContent)) {
      const text = FILLER_REPLIES[Math.floor(Math.random() * FILLER_REPLIES.length)] ?? FILLER_REPLIES[0];
      return { text, persistChatMemory: false };
    }

    const query = lastUserContent.slice(0, 500);
    const useMemory = options?.useMemory === true;
    const invokeMemory = useMemory || shouldInvokeMemorySubAgent(query);
    const depth: "normal" | "deep" = useMemory ? "deep" : "normal";

    let overview = "";
    try {
      overview = (await this.fetchDaysMetaOverview(this.daysOverviewMaxChars)).trim();
    } catch (e) {
      console.error("[chat] days meta overview failed:", e);
    }

    let system = SYSTEM_MAIN_AGENT;
    if (overview) {
      system += `\n\n${MEMORY_DAYS_OVERVIEW_SECTION}\n${overview}`;
    }

    if (invokeMemory) {
      const cap = depth === "deep" ? 32000 : 24000;
      let baseline = "";
      try {
        baseline = (await this.fetchMemoryBaseline(cap)).trim();
      } catch (e) {
        console.error("[chat] memory baseline failed:", e);
      }
      if (baseline) {
        system += `\n\n${MEMORY_BASELINE_APPEND}\n${baseline}`;
      }
    }

    if (!this.client) {
      const hasContext = Boolean(overview) || invokeMemory;
      if (hasContext) {
        return {
          text:
            `[离线模式，未配置 OPENAI_API_KEY]\n\n` +
            `本回合 system 已含：${overview ? "按日摘要索引" : ""}${overview && invokeMemory ? " + " : ""}${invokeMemory ? "MEMORY/今昨原文（若已生成）" : ""}。配置 Key 后主 Agent 将结合上文与你对话。\n\n` +
            `用户说：${lastUserContent}`,
          persistChatMemory: true,
        };
      }
      return {
        text: `[离线模式，未配置 OPENAI_API_KEY]\n\n用户说：${lastUserContent}`,
        persistChatMemory: true,
      };
    }

    const dialogue = this.onlyUserAssistant(history);
    const split = this.splitHistoryForCompress(dialogue);
    let systemForApi = system;
    let messagesForApi: ChatMessage[] = dialogue;
    if (split) {
      try {
        const summary = await this.summarizeOlderThread(split.older);
        messagesForApi = split.tail;
        if (summary) {
          systemForApi += `\n\n【更早对话摘要（非逐字引用）】\n${summary}`;
        }
      } catch (e) {
        console.error("[chat] history compress / summary failed:", e);
        messagesForApi = split.tail;
      }
    }

    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: systemForApi },
      ...messagesForApi.map((m) => ({ role: m.role, content: m.content })),
    ];

    try {
      const res = await this.client.chat.completions.create({
        model: this.chatModel,
        messages,
        temperature: this.chatTemperature,
        frequency_penalty: this.chatFrequencyPenalty,
        presence_penalty: this.chatPresencePenalty,
        max_tokens: this.chatMaxTokens,
      });
      const text = res.choices[0]?.message?.content?.trim();
      return { text: text ?? "（模型无输出）", persistChatMemory: true };
    } catch (e) {
      if (e instanceof APIError) {
        const errBody =
          e.error && typeof e.error === "object" && e.error !== null && "message" in e.error
            ? String((e.error as { message?: string }).message ?? "")
            : "";
        const base = [e.message, errBody].filter(Boolean).join(" — ") || "无响应体";
        if (e.status === 404) {
          throw new Error(
            `${base}（HTTP 404：请核对 .env 中 OPENAI_CHAT_MODEL 与 OPENAI_BASE_URL 是否与当前服务商文档一致。）`
          );
        }
        throw new Error(`上游 API 错误 HTTP ${String(e.status ?? "?")}: ${base}`);
      }
      throw e;
    }
  }
}

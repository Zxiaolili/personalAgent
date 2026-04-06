import { z } from "zod";

const optionalUrl = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().url().optional()
);

const envSchema = z.object({
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().url().optional()
  ),
  /** 聊天补全模型 id；须与 OPENAI_BASE_URL 提供方文档一致，仅通过 .env 配置 */
  OPENAI_CHAT_MODEL: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.string().min(1, "请在 .env 中设置非空的 OPENAI_CHAT_MODEL")
  ),
  /** 未设置则用代码内默认值；部分兼容接口不支持 penalty，可改为 0 或留空 */
  OPENAI_CHAT_TEMPERATURE: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().min(0).max(2).optional()
  ),
  OPENAI_CHAT_FREQUENCY_PENALTY: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().min(-2).max(2).optional()
  ),
  OPENAI_CHAT_PRESENCE_PENALTY: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().min(-2).max(2).optional()
  ),
  /** 主对话 completion 的 max_tokens；不填则用服务内默认（偏短答） */
  OPENAI_CHAT_MAX_TOKENS: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().min(64).max(32000).optional()
  ),
  /**
   * 长对话时先摘要更早轮次再发主模型：true/1（默认）或 false/0 关闭
   */
  OPENAI_CHAT_COMPRESS_HISTORY: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().optional()
    )
    .transform((v) => {
      if (v === undefined) return true;
      const s = v.trim().toLowerCase();
      if (s === "false" || s === "0" || s === "no" || s === "off") return false;
      return true;
    }),
  /** 保留最近多少条 user/assistant 原文（建议偶数，如 12=6 轮）；奇数会自动减 1 */
  OPENAI_CHAT_HISTORY_KEEP_MESSAGES: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().min(2).max(64).optional()
  ),
  /** 送入「摘要」调用的更早对话文本上限（字符） */
  OPENAI_CHAT_SUMMARY_MAX_INPUT_CHARS: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().min(2000).max(200000).optional()
  ),
  /** 历史压缩摘要专用；留空则使用 OPENAI_CHAT_MODEL */
  OPENAI_CHAT_SUMMARY_MODEL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().optional()
  ),
  /** 日记/对话日 meta 的 LLM 摘要；留空则使用 OPENAI_CHAT_MODEL */
  OPENAI_MEMORY_DAY_META_MODEL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().optional()
  ),
  /**
   * 语音转写专用（OpenAI Whisper 兼容）。百炼 compatible-mode 无 /audio/transcriptions，
   * 若聊天走 DashScope，请另填官方 OpenAI 或其它提供 Whisper 的地址，否则会 404。
   */
  OPENAI_WHISPER_BASE_URL: optionalUrl,
  OPENAI_WHISPER_API_KEY: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().optional()
  ),
  /** 服务端 /audio/transcriptions 模型 id；启用 OpenAIWhisperStt 时必填（见 createSpeechToText） */
  OPENAI_WHISPER_MODEL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().optional()
  ),
  PORT: z.coerce.number().default(8787),
  DATA_DIR: z.string().default("./data"),
  /**
   * 若设置 cron 表达式，网关进程内会定时执行记忆元数据索引（侧车 YAML）。
   * 例：每天 0 点（服务器时区，建议同时设置 TZ=Asia/Shanghai）填 `0 0 * * *`
   */
  MEMORY_META_INDEX_CRON: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().optional()
  ),
  /** 每轮 system 注入的 meta/days 摘要总长度上限（字符） */
  MEMORY_DAYS_OVERVIEW_MAX_CHARS: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().min(2000).max(200000).optional()
  ),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(overrides?: Record<string, string | undefined>): AppConfig {
  const merged = { ...process.env, ...overrides };
  return envSchema.parse(merged);
}

/** 日 meta 摘要所用模型（仅来自 env，回退到聊天模型） */
export function effectiveMemoryDayMetaModel(c: AppConfig): string {
  return c.OPENAI_MEMORY_DAY_META_MODEL?.trim() || c.OPENAI_CHAT_MODEL;
}

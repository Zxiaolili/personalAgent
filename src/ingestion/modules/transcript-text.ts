import { z } from "zod";
import type { InputModule } from "../types.js";

const schema = z.object({
  text: z.string().min(1),
  title: z.string().optional(),
});

/**
 * 客户端已完成语音→文字后的纯文本入库（如浏览器 Web Speech API），
 * 不经过服务端多模态或 Whisper。
 */
export class TranscriptTextInputModule implements InputModule {
  readonly id = "transcript";
  readonly description = "客户端语音转写后的纯文本";

  async ingest(payload: unknown) {
    const p = schema.parse(payload);
    return [
      {
        raw: payload,
        suggestedTitle: p.title,
        text: p.text,
        kind: "voice_transcript" as const,
        metadata: { stt: "client_browser" },
      },
    ];
  }
}

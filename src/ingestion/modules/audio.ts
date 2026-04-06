import { z } from "zod";
import type { SpeechToText } from "../../speech/types.js";
import type { InputModule } from "../types.js";

const audioSchema = z.object({
  mimeType: z.string().default("audio/webm"),
  dataBase64: z.string().min(1),
  title: z.string().optional(),
});

/**
 * 音频录入：依赖注入 SpeechToText，便于替换为本地/其他云厂商实现。
 */
export class AudioInputModule implements InputModule {
  readonly id = "audio";
  readonly description = "音频转写后作为记忆存储";

  constructor(private readonly stt: SpeechToText) {}

  async ingest(payload: unknown) {
    const p = audioSchema.parse(payload);
    const text = await this.stt.transcribe({
      mimeType: p.mimeType,
      dataBase64: p.dataBase64,
    });
    return [
      {
        raw: { ...p, dataBase64: "<omitted>" },
        suggestedTitle: p.title,
        text,
        kind: "voice_transcript" as const,
        metadata: { stt: this.stt.name, mimeType: p.mimeType },
      },
    ];
  }
}

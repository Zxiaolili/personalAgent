import { z } from "zod";
import type { InputModule } from "../types.js";

const diarySchema = z.object({
  text: z.string().min(1),
  title: z.string().optional(),
  mood: z.string().optional(),
});

export class DiaryInputModule implements InputModule {
  readonly id = "diary";
  readonly description = "纯文本日记录入";

  async ingest(payload: unknown) {
    const p = diarySchema.parse(payload);
    return [
      {
        raw: payload,
        suggestedTitle: p.title,
        text: p.text,
        kind: "diary" as const,
        metadata: p.mood ? { mood: p.mood } : undefined,
      },
    ];
  }
}

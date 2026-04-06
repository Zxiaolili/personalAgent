import { z } from "zod";
import type { InputModule } from "../types.js";

const schema = z.object({
  text: z.string().min(1),
  title: z.string().optional(),
});

/** 长段落：日记节选、随想、复制粘贴的思考等，与结构化日记区分 */
export class NoteInputModule implements InputModule {
  readonly id = "note";
  readonly description = "笔记/思考长段落（纯文本）";

  async ingest(payload: unknown) {
    const p = schema.parse(payload);
    return [
      {
        raw: payload,
        suggestedTitle: p.title,
        text: p.text,
        kind: "note" as const,
        metadata: { sourceModule: "note" },
      },
    ];
  }
}

import { createHash } from "node:crypto";
import type { MemoryKind } from "./types.js";

/** 与写入端一致：同一块内容解析出的 id 稳定 */
export function stableBlockId(createdAt: string, kind: string, content: string): string {
  return createHash("sha256").update(`${createdAt}|${kind}|${content}`).digest("hex").slice(0, 16);
}

export interface ParsedMarkdownBlock {
  id: string;
  createdAt: string;
  kind: MemoryKind;
  title?: string;
  content: string;
  /** 例如 2026-04-05.md */
  sourceFile: string;
}

function parseHeaderLine(line: string): { createdAt: string; kind: MemoryKind; title: string } | null {
  const m = /^(.+?) \| (diary|voice_transcript|note|chat) \| (.*)$/.exec(line.trim());
  if (!m) return null;
  return { createdAt: m[1].trim(), kind: m[2] as MemoryKind, title: m[3].trim() };
}

/** 解析单日 memory/YYYY-MM-DD.md 中的 ### 块 */
export function parseDailyFile(content: string, sourceFile: string): ParsedMarkdownBlock[] {
  const blocks: ParsedMarkdownBlock[] = [];
  const lines = content.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("### ")) {
      const header = line.slice(4).trim();
      const parsed = parseHeaderLine(header);
      i++;
      const bodyLines: string[] = [];
      while (i < lines.length && !lines[i].startsWith("### ")) {
        bodyLines.push(lines[i]);
        i++;
      }
      if (parsed) {
        const body = bodyLines.join("\n").trim();
        blocks.push({
          id: stableBlockId(parsed.createdAt, parsed.kind, body),
          createdAt: parsed.createdAt,
          kind: parsed.kind,
          title: parsed.title === "—" ? undefined : parsed.title,
          content: body,
          sourceFile,
        });
      }
    } else {
      i++;
    }
  }
  return blocks;
}

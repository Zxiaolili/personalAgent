import { mkdir, readFile, readdir, appendFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import type { MemoryKind, MemoryRecord, MemoryStore } from "./types.js";
import { localDateKey } from "./local-date-key.js";
import { parseDailyFile, stableBlockId, type ParsedMarkdownBlock } from "./parse-daily-md.js";
import { rerankMemoriesByQuery } from "./search-keywords.js";

function escapeHeaderTitle(title: string | undefined): string {
  if (!title) return "—";
  return title.replace(/\|/g, "｜").replace(/\r?\n/g, " ").trim() || "—";
}

const DEFAULT_MEMORY_MD = `# 长期记忆（MEMORY.md）

把稳定偏好、重要约定、长期目标、常用人名地名等写在这里；触发「记忆子代理」时会与今日/昨日日笔记一并加载。

Markdown 为权威来源，可直接编辑本文件。
`;

async function fileExists(p: string): Promise<boolean> {
  try {
    await readFile(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * 记忆工作区：根目录 MEMORY.md（长期）+ memory/YYYY-MM-DD.md（按日笔记）。
 * 权威数据为 Markdown；检索为全文块扫描（后续可换向量索引等）。
 * 侧车元数据见 meta/（由 npm run memory:index 或定时任务生成）。
 */
export class WorkspaceMarkdownStore implements MemoryStore {
  constructor(private readonly workspaceRoot: string) {}

  private memoryDir(): string {
    return path.join(this.workspaceRoot, "memory");
  }

  private memoryMdPath(): string {
    return path.join(this.workspaceRoot, "MEMORY.md");
  }

  async initWorkspace(): Promise<void> {
    await mkdir(this.memoryDir(), { recursive: true });
    const mem = this.memoryMdPath();
    if (!(await fileExists(mem))) {
      await writeFile(mem, DEFAULT_MEMORY_MD, "utf-8");
    }
  }

  /** 若存在旧版 memories.jsonl，则导入为 Markdown 块并重命名为 .migrated */
  async migrateFromJsonlIfPresent(jsonlPath: string): Promise<void> {
    if (!(await fileExists(jsonlPath))) return;
    const raw = await readFile(jsonlPath, "utf-8");
    const lines = raw.split("\n").filter(Boolean);
    if (lines.length === 0) return;
    await this.initWorkspace();
    for (const line of lines) {
      const r = JSON.parse(line) as MemoryRecord;
      await this.writeBlock(r.createdAt, r.kind, r.title, r.content, r.id);
    }
    await rename(jsonlPath, `${jsonlPath}.migrated`);
  }

  private async writeBlock(
    createdAt: string,
    kind: MemoryKind,
    title: string | undefined,
    content: string,
    fixedId?: string
  ): Promise<MemoryRecord> {
    await this.initWorkspace();
    const dayKey = localDateKey(new Date(createdAt));
    const filePath = path.join(this.memoryDir(), `${dayKey}.md`);
    const headerTitle = escapeHeaderTitle(title);
    const block = `### ${createdAt} | ${kind} | ${headerTitle}\n\n${content.trim()}\n\n`;
    await appendFile(filePath, block, "utf-8");
    const full: MemoryRecord = {
      id: fixedId ?? stableBlockId(createdAt, kind, content.trim()),
      kind,
      title,
      content,
      createdAt,
    };
    return full;
  }

  async append(record: Omit<MemoryRecord, "id" | "createdAt">): Promise<MemoryRecord> {
    const createdAt = new Date().toISOString();
    return this.writeBlock(createdAt, record.kind, record.title, record.content);
  }

  private async listDailyFiles(): Promise<string[]> {
    const dir = this.memoryDir();
    try {
      const names = await readdir(dir);
      return names
        .filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n))
        .sort();
    } catch {
      return [];
    }
  }

  private async loadAllBlocks(): Promise<ParsedMarkdownBlock[]> {
    const files = await this.listDailyFiles();
    const all: ParsedMarkdownBlock[] = [];
    for (const name of files) {
      const p = path.join(this.memoryDir(), name);
      const content = await readFile(p, "utf-8");
      all.push(...parseDailyFile(content, name));
    }
    return all;
  }

  async search(query: string, limit = 20): Promise<MemoryRecord[]> {
    const q = query.toLowerCase();
    if (!q) return [];
    const blocks = await this.loadAllBlocks();
    const hit = blocks.filter((b) => {
      const t = `${b.title ?? ""} ${b.content}`.toLowerCase();
      return t.includes(q);
    });
    return hit.slice(-limit).reverse().map((b) => ({
      id: b.id,
      kind: b.kind,
      title: b.title,
      content: b.content,
      createdAt: b.createdAt,
    }));
  }

  async searchReranked(query: string, limit = 20): Promise<MemoryRecord[]> {
    const q = query.trim();
    if (!q) return [];
    const blocks = await this.loadAllBlocks();
    const records: MemoryRecord[] = blocks.map((b) => ({
      id: b.id,
      kind: b.kind,
      title: b.title,
      content: b.content,
      createdAt: b.createdAt,
    }));
    return rerankMemoriesByQuery(records, q, limit);
  }

  async recent(limit = 30): Promise<MemoryRecord[]> {
    const blocks = await this.loadAllBlocks();
    blocks.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return blocks.slice(-limit).reverse().map((b) => ({
      id: b.id,
      kind: b.kind,
      title: b.title,
      content: b.content,
      createdAt: b.createdAt,
    }));
  }

  /**
   * 读取 meta/days/*.yaml 中的日记/对话摘要，按日期**新→旧**拼接（截断时保留更近的日期）。
   */
  async readDaysMetaOverview(maxChars: number): Promise<string> {
    const dir = path.join(this.workspaceRoot, "meta", "days");
    let names: string[] = [];
    try {
      names = (await readdir(dir))
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.yaml$/.test(f))
        .sort()
        .reverse();
    } catch {
      return "";
    }
    const chunks: string[] = [];
    for (const n of names) {
      const raw = await readFile(path.join(dir, n), "utf-8").catch(() => "");
      if (!raw.trim()) continue;
      let doc: Record<string, unknown>;
      try {
        doc = parse(raw) as Record<string, unknown>;
      } catch {
        continue;
      }
      const date = String(doc.date ?? n.replace(/\.yaml$/i, ""));
      const ds = String(doc.diary_summary ?? "").trim();
      const cs = String(doc.chat_session_summary ?? "").trim();
      if (!ds && !cs) continue;
      let chunk = `### ${date}\n`;
      if (ds) chunk += `日记摘要：\n${ds}\n\n`;
      if (cs) chunk += `对话摘要：\n${cs}\n\n`;
      chunks.push(chunk);
    }
    if (chunks.length === 0) return "";
    let out = chunks.join("---\n");
    if (out.length > maxChars) {
      out =
        out.slice(0, maxChars) +
        "\n\n…（按日摘要已截断；更早日期的内容在后文被省略，全文在本地 meta/days/ 与 memory/）\n";
    }
    return out;
  }

  /**
   * 整段加载 MEMORY.md + 今日与昨日日笔记原文（触发「结合记忆」等时附加）。
   */
  async readMemoryBaseline(maxChars = 24000): Promise<string> {
    await this.initWorkspace();
    const parts: string[] = [];
    const longTerm = await readFile(this.memoryMdPath(), "utf-8").catch(() => "");
    const lt = longTerm.trim();
    if (lt) {
      parts.push("### MEMORY.md（长期）\n\n" + lt);
    }
    const today = localDateKey(new Date());
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const yesterday = localDateKey(y);
    for (const d of [today, yesterday]) {
      const p = path.join(this.memoryDir(), `${d}.md`);
      const text = await readFile(p, "utf-8").catch(() => "");
      if (text.trim()) {
        parts.push(`### memory/${d}.md（日笔记）\n\n` + text.trim());
      }
    }
    let out = parts.join("\n\n---\n\n");
    if (!out.trim()) return "（MEMORY.md 与今/昨日日笔记暂无内容，可在工作区编辑 MEMORY.md 或继续对话/录入。）";
    if (out.length > maxChars) {
      out = out.slice(0, maxChars) + "\n\n…（已截断）";
    }
    return out;
  }
}

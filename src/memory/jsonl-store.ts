import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, appendFile } from "node:fs/promises";
import path from "node:path";
import { rerankMemoriesByQuery } from "./search-keywords.js";
import type { MemoryRecord, MemoryStore } from "./types.js";

function idFromContent(content: string): string {
  return createHash("sha256").update(content + randomBytes(8).toString("hex")).digest("hex").slice(0, 16);
}

export class JsonlMemoryStore implements MemoryStore {
  constructor(private readonly filePath: string) {}

  private async ensureFile(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      await readFile(this.filePath);
    } catch {
      await appendFile(this.filePath, "");
    }
  }

  private async readAll(): Promise<MemoryRecord[]> {
    await this.ensureFile();
    const raw = await readFile(this.filePath, "utf-8");
    const lines = raw.split("\n").filter(Boolean);
    return lines.map((line) => JSON.parse(line) as MemoryRecord);
  }

  async append(
    record: Omit<MemoryRecord, "id" | "createdAt">
  ): Promise<MemoryRecord> {
    await this.ensureFile();
    const full: MemoryRecord = {
      ...record,
      id: idFromContent(record.content + Date.now().toString()),
      createdAt: new Date().toISOString(),
    };
    await appendFile(this.filePath, JSON.stringify(full) + "\n");
    return full;
  }

  async search(query: string, limit = 20): Promise<MemoryRecord[]> {
    const all = await this.readAll();
    const q = query.toLowerCase();
    const scored = all
      .map((r) => {
        const text = `${r.title ?? ""} ${r.content}`.toLowerCase();
        const hit = text.includes(q) ? 1 : 0;
        return { r, hit };
      })
      .filter((x) => x.hit > 0)
      .map((x) => x.r);
    return scored.slice(-limit).reverse();
  }

  async searchReranked(query: string, limit = 20): Promise<MemoryRecord[]> {
    const q = query.trim();
    if (!q) return [];
    const all = await this.readAll();
    return rerankMemoriesByQuery(all, q, limit);
  }

  async readDaysMetaOverview(_maxChars: number): Promise<string> {
    return "";
  }

  async recent(limit = 30): Promise<MemoryRecord[]> {
    const all = await this.readAll();
    return all.slice(-limit).reverse();
  }
}

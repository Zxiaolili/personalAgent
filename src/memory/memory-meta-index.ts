import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { parse, stringify } from "yaml";
import { parseDailyFile, type ParsedMarkdownBlock } from "./parse-daily-md.js";

const SCHEMA_VERSION = 1;

export interface MemoryMetaIndexStats {
  blocksScanned: number;
  blocksWritten: number;
  blocksSkippedUnchanged: number;
  memoryMdUpdated: boolean;
  memoryMdSkippedUnchanged: boolean;
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await access(p, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function syncParsedBlock(
  metaBlocksDir: string,
  b: ParsedMarkdownBlock,
  indexedAt: string,
  force: boolean
): Promise<"written" | "skipped"> {
  const hash = sha256Hex(b.content);
  const metaPath = path.join(metaBlocksDir, `${b.id}.yaml`);
  let unchanged = false;
  if (!force && (await pathExists(metaPath))) {
    try {
      const raw = await readFile(metaPath, "utf-8");
      const prev = parse(raw) as Record<string, unknown> | null;
      if (
        prev &&
        Number(prev.schema_version) === SCHEMA_VERSION &&
        prev.content_sha256 === hash
      ) {
        unchanged = true;
      }
    } catch {
      /* 损坏则重写 */
    }
  }
  if (unchanged) return "skipped";
  const doc: Record<string, unknown> = {
    schema_version: SCHEMA_VERSION,
    id: b.id,
    source_file: `memory/${b.sourceFile}`,
    created_at: b.createdAt,
    kind: b.kind,
    content_sha256: hash,
    content_char_count: b.content.length,
    indexed_at: indexedAt,
  };
  if (b.title !== undefined) doc.title = b.title;
  await writeFile(
    metaPath,
    stringify(doc, { lineWidth: 1024, sortMapEntries: true }) + "\n",
    "utf-8"
  );
  return "written";
}

/**
 * 仅同步单日 memory/YYYY-MM-DD.md 内各块的侧车 YAML（用于上传/对话后的增量索引）。
 */
export async function indexDailyMarkdownFile(
  workspaceRoot: string,
  dayBasename: string
): Promise<{ scanned: number; written: number; skipped: number }> {
  if (!/^\d{4}-\d{2}-\d{2}\.md$/.test(dayBasename)) {
    return { scanned: 0, written: 0, skipped: 0 };
  }
  const metaBlocksDir = path.join(workspaceRoot, "meta", "blocks");
  await mkdir(metaBlocksDir, { recursive: true });
  const filePath = path.join(workspaceRoot, "memory", dayBasename);
  const content = await readFile(filePath, "utf-8").catch(() => "");
  const blocks = parseDailyFile(content, dayBasename);
  const indexedAt = new Date().toISOString();
  let written = 0;
  let skipped = 0;
  for (const b of blocks) {
    const r = await syncParsedBlock(metaBlocksDir, b, indexedAt, false);
    if (r === "written") written++;
    else skipped++;
  }
  return { scanned: blocks.length, written, skipped };
}

/**
 * 扫描记忆工作区，为每个结构化块与 MEMORY.md 生成侧车 YAML（不修改原 Markdown）。
 * 增量：content_sha256 未变则跳过写入。
 */
export async function runMemoryMetaIndex(
  workspaceRoot: string,
  options?: { force?: boolean }
): Promise<MemoryMetaIndexStats> {
  const force = options?.force === true;
  const metaRoot = path.join(workspaceRoot, "meta");
  const metaBlocksDir = path.join(metaRoot, "blocks");
  await mkdir(metaBlocksDir, { recursive: true });

  const memoryDir = path.join(workspaceRoot, "memory");
  await mkdir(memoryDir, { recursive: true });

  const stats: MemoryMetaIndexStats = {
    blocksScanned: 0,
    blocksWritten: 0,
    blocksSkippedUnchanged: 0,
    memoryMdUpdated: false,
    memoryMdSkippedUnchanged: false,
  };

  const indexedAt = new Date().toISOString();

  let names: string[] = [];
  try {
    names = (await readdir(memoryDir))
      .filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n))
      .sort();
  } catch {
    names = [];
  }

  for (const name of names) {
    const content = await readFile(path.join(memoryDir, name), "utf-8");
    const blocks = parseDailyFile(content, name);
    for (const b of blocks) {
      stats.blocksScanned++;
      const r = await syncParsedBlock(metaBlocksDir, b, indexedAt, force);
      if (r === "written") stats.blocksWritten++;
      else stats.blocksSkippedUnchanged++;
    }
  }

  const memPath = path.join(workspaceRoot, "MEMORY.md");
  const memMetaPath = path.join(metaRoot, "MEMORY.md.yaml");
  let memBody = "";
  try {
    memBody = await readFile(memPath, "utf-8");
  } catch {
    memBody = "";
  }
  const memHash = sha256Hex(memBody);
  let memUnchanged = false;
  if (!force && (await pathExists(memMetaPath))) {
    try {
      const raw = await readFile(memMetaPath, "utf-8");
      const prev = parse(raw) as Record<string, unknown> | null;
      if (
        prev &&
        Number(prev.schema_version) === SCHEMA_VERSION &&
        prev.content_sha256 === memHash
      ) {
        memUnchanged = true;
      }
    } catch {
      /* rewrite */
    }
  }
  if (memUnchanged) {
    stats.memoryMdSkippedUnchanged = true;
  } else {
    const doc = {
      schema_version: SCHEMA_VERSION,
      source_file: "MEMORY.md",
      content_sha256: memHash,
      content_char_count: memBody.length,
      indexed_at: indexedAt,
    };
    await writeFile(
      memMetaPath,
      stringify(doc, { lineWidth: 1024, sortMapEntries: true }) + "\n",
      "utf-8"
    );
    stats.memoryMdUpdated = true;
  }

  return stats;
}

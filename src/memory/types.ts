export type MemoryKind = "diary" | "voice_transcript" | "note" | "chat";

export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  title?: string;
  content: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface MemoryStore {
  append(record: Omit<MemoryRecord, "id" | "createdAt">): Promise<MemoryRecord>;
  search(query: string, limit?: number): Promise<MemoryRecord[]>;
  /** 问句关键词检索 + 相关性重排（优先于整句 search） */
  searchReranked(query: string, limit?: number): Promise<MemoryRecord[]>;
  recent(limit?: number): Promise<MemoryRecord[]>;
  /** 长期 MEMORY.md + 今/昨日日笔记原文，供记忆子代理打底（可选实现） */
  readMemoryBaseline?(maxChars?: number): Promise<string>;
  /** meta/days/*.yaml 按日摘要拼接，供每轮对话注入（可选实现） */
  readDaysMetaOverview?(maxChars: number): Promise<string>;
}

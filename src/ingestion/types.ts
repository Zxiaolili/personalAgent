import type { MemoryKind } from "../memory/types.js";

/** 录入模块产出的标准化片段，由 Gateway 统一写入 Memory */
export interface IngestPayload {
  raw: unknown;
  suggestedTitle?: string;
  text: string;
  kind: MemoryKind;
  metadata?: Record<string, unknown>;
}

export interface InputModule {
  readonly id: string;
  /** 人类可读说明，用于配置与调试 */
  readonly description: string;
  ingest(payload: unknown): Promise<IngestPayload[]>;
}

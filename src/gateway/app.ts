import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { ChatService } from "../agent/chat-service.js";
import type { InputModuleRegistry } from "../ingestion/registry.js";
import type { MemoryStore } from "../memory/types.js";

const CHAT_MEMORY_MAX_CHARS = 32000;

function buildChatMemoryRecord(userText: string, assistantText: string) {
  let content = `用户：${userText}\n助手：${assistantText}`;
  if (content.length > CHAT_MEMORY_MAX_CHARS) {
    content = `${content.slice(0, CHAT_MEMORY_MAX_CHARS)}\n…（本条过长已截断）`;
  }
  const firstLine = userText.split(/\n/)[0]?.trim().slice(0, 48) ?? "";
  const title = firstLine ? `对话：${firstLine}` : "对话摘录";
  return { content, title };
}

export function createGatewayApp(deps: {
  registry: InputModuleRegistry;
  memory: MemoryStore;
  chat: ChatService;
  /** 静态页目录，默认 ./public（请在项目根目录启动进程） */
  publicDir?: string;
  /** 日记写入 / 对话摘录写入后刷新 meta/days 与块索引（防抖，不阻塞响应） */
  onDayMeta?: (p: { createdAt: string; reason: "diary" | "chat" }) => void;
}) {
  const app = new Hono();
  const publicRoot = deps.publicDir ?? "./public";
  app.use("/*", cors());

  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/favicon.ico", (c) => c.body(null, 204));

  app.get("/v1/input-modules", (c) => c.json({ modules: deps.registry.list() }));

  app.post("/v1/ingest/:moduleId", async (c) => {
    const moduleId = c.req.param("moduleId");
    const mod = deps.registry.get(moduleId);
    if (!mod) return c.json({ error: "unknown_module", moduleId }, 404);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    try {
      const chunks = await mod.ingest(body);
      const saved = [];
      for (const ch of chunks) {
        const rec = await deps.memory.append({
          kind: ch.kind,
          title: ch.suggestedTitle,
          content: ch.text,
          metadata: { ...ch.metadata, sourceModule: mod.id },
        });
        saved.push(rec);
      }
      if (deps.onDayMeta && moduleId === "diary") {
        for (const rec of saved) {
          if (rec.kind === "diary") {
            deps.onDayMeta({ createdAt: rec.createdAt, reason: "diary" });
          }
        }
      }
      return c.json({ saved });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return c.json({ error: "ingest_failed", message }, 422);
    }
  });

  app.post("/v1/chat", async (c) => {
    let body: { messages?: { role: string; content: string }[]; useMemory?: boolean };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const messages = body.messages ?? [];
    const useMemory = body.useMemory === true;
    const normalized = messages
      .filter((m) => m.role === "user" || m.role === "assistant" || m.role === "system")
      .map((m) => ({ role: m.role as "user" | "assistant" | "system", content: m.content }));
    try {
      const { text, persistChatMemory } = await deps.chat.reply(normalized, { useMemory });
      const lastUser = [...normalized].reverse().find((m) => m.role === "user");
      const userContent = lastUser?.content?.trim() ?? "";
      if (userContent.length > 0 && persistChatMemory) {
        try {
          const { content, title } = buildChatMemoryRecord(userContent, text);
          const rec = await deps.memory.append({
            kind: "chat",
            title,
            content,
            metadata: { source: "chat_api" },
          });
          deps.onDayMeta?.({ createdAt: rec.createdAt, reason: "chat" });
        } catch (err) {
          console.error("chat memory append failed:", err);
        }
      }
      return c.json({ reply: text });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return c.json({ error: "chat_failed", message }, 500);
    }
  });

  app.get("/v1/memories/recent", async (c) => {
    const limit = Number(c.req.query("limit") ?? "30");
    const items = await deps.memory.recent(Number.isFinite(limit) ? limit : 30);
    return c.json({ items });
  });

  app.get("/*", serveStatic({ root: publicRoot, index: "index.html" }));

  app.notFound((c) =>
    c.json(
      {
        error: "not_found",
        method: c.req.method,
        path: c.req.path,
        hint: "对话与录入请打开 GET / 的网页；API 以 /v1/ 开头。",
      },
      404
    )
  );

  return app;
}

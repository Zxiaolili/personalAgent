import type { MemoryRecord } from "./types.js";

const STOP = new Set([
  "的",
  "了",
  "是",
  "我",
  "你",
  "在",
  "有",
  "就",
  "不",
  "吗",
  "呢",
  "啊",
  "嗯",
  "哦",
  "呀",
  "吧",
  "嘛",
  "什么",
  "怎么",
  "这个",
  "那个",
  "还是",
  "或者",
  "可以",
  "一下",
  "为什么",
  "如何",
  "有没有",
  "想",
  "要",
  "会",
  "能",
  "对",
  "和",
  "与",
  "很",
  "都",
  "也",
  "还",
  "他",
  "她",
  "它",
  "那",
  "哪",
  "么",
  "着",
  "过",
  "来",
  "去",
  "说",
  "做",
  "到",
  "给",
  "让",
  "被",
  "跟",
  "把",
  "从",
  "向",
  "为",
  "以",
  "及",
  "但",
  "而",
  "如果",
  "因为",
  "所以",
  "然后",
  "今天",
  "现在",
  "时候",
  "知道",
  "觉得",
  "感觉",
  "真的",
  "其实",
]);

/**
 * 从用户问句抽取检索词：整句（短）、连续汉字段、双字滑窗、英文数字词。
 * 用于记忆库子串命中 + 重排，避免「整句 includes」几乎永远搜不到。
 */
export function extractSearchTerms(query: string, maxTerms = 18): string[] {
  const s = query.trim().slice(0, 500);
  if (!s) return [];
  const terms = new Set<string>();
  const lower = s.toLowerCase();

  if (lower.length >= 3 && lower.length <= 72) {
    terms.add(lower);
  }

  for (const m of lower.match(/[a-z0-9][a-z0-9._-]{1,}/g) ?? []) {
    if (m.length >= 2) terms.add(m);
  }

  for (const m of s.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    if (!STOP.has(m)) terms.add(m);
    if (m.length >= 3 && m.length <= 16) {
      for (let i = 0; i <= m.length - 2; i++) {
        const bi = m.slice(i, i + 2);
        if (!STOP.has(bi)) terms.add(bi);
      }
    }
  }

  return [...terms]
    .filter((t) => t.length >= 2 && !STOP.has(t))
    .sort((a, b) => b.length - a.length)
    .slice(0, maxTerms);
}

function recencyBoost(createdAt: string): number {
  const days = (Date.now() - new Date(createdAt).getTime()) / 86_400_000;
  if (!Number.isFinite(days) || days < 0) return 0;
  return Math.max(0, 1.2 - Math.min(90, days) / 90) * 0.35;
}

/** 多关键词命中加权；标题命中略高；整句子串额外加分；略偏好新记录 */
export function scoreMemoryMatch(record: MemoryRecord, terms: string[], fullQueryLower: string): number {
  const titleL = (record.title ?? "").toLowerCase();
  const contentL = record.content.toLowerCase();
  const blob = `${titleL} ${contentL}`;
  let score = 0;

  if (fullQueryLower.length >= 4 && fullQueryLower.length <= 72 && blob.includes(fullQueryLower)) {
    score += 4;
  }

  for (const t of terms) {
    if (t.length < 2 || !blob.includes(t)) continue;
    let w = 1 + Math.min(2.5, t.length / 6);
    if (titleL.includes(t)) w += 1.8;
    if (record.kind === "chat" && contentL.includes(t)) w += 0.25;
    score += w;
  }

  score += recencyBoost(record.createdAt);
  return score;
}

/** 对全量记录按问句相关性排序，返回 top limit（仅分>0） */
export function rerankMemoriesByQuery(records: MemoryRecord[], query: string, limit: number): MemoryRecord[] {
  const fq = query.trim().toLowerCase().slice(0, 500);
  const terms = extractSearchTerms(query);
  if (terms.length === 0 && fq.length < 3) return [];

  const effectiveTerms = terms.length > 0 ? terms : fq.length >= 3 ? [fq.slice(0, 72)] : [];

  const scored = records
    .map((r) => ({ r, s: scoreMemoryMatch(r, effectiveTerms, fq) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);

  return scored.slice(0, limit).map((x) => x.r);
}

/**
 * 检测是否应由「记忆子代理」对历史日记/转写做检索，再交给主 Agent 回答。
 * 命中任一关键词即触发（可按需增删）。
 */
const MEMORY_SUB_AGENT_KEYWORDS = [
  "决策",
  "决定",
  "选哪个",
  "怎么办",
  "要不要",
  "纠结",
  "两难",
  "利弊",
  "复盘",
  "回顾",
  "总结",
  "日记",
  "还记得",
  "根据我记",
  "根据我之前",
  "翻翻",
  "帮我分析",
  "分析一下",
  "整理一下",
  "备忘录",
  "写过什么",
  "上次说",
  "生活记录",
  "手帐",
  "给点建议",
  "拿不准",
  "怎么选",
  "帮我选",
  "结合我",
  "依据我",
  "我之前记",
  "记下来的",
  "语音笔记",
];

export function shouldInvokeMemorySubAgent(userText: string): boolean {
  const t = userText.trim();
  if (t.length < 2) return false;
  return MEMORY_SUB_AGENT_KEYWORDS.some((k) => t.includes(k));
}

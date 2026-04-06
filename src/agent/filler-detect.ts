/**
 * 识别「几乎无语义、仅语气/迟疑」的极短输入，避免无意义地调用大模型。
 */
export function isFillerOnlyUserMessage(raw: string): boolean {
  const t = raw.trim().toLowerCase();
  if (t.length === 0) return false;
  /** 略长就不当纯语气词，避免误伤正常短句 */
  if (t.length > 14) return false;

  const noPunct = t.replace(/[.。!！?？~～…，,、；;:：'"''""\s\-_=+*/\\|<>()[\]{}《》「」『』、]/g, "");
  if (noPunct.length === 0) return false;

  const fillers = new Set([
    "emm",
    "emmm",
    "emmmm",
    "um",
    "umm",
    "uh",
    "uhh",
    "eh",
    "er",
    "erm",
    "hmm",
    "hm",
    "em",
    "嗯",
    "嗯嗯",
    "嗯嗯嗯",
    "呃",
    "呃呃",
    "哦",
    "哦哦",
    "啊",
    "啊啊",
    "诶",
    "哎",
    "唔",
    "额",
    "嗷",
  ]);

  if (fillers.has(noPunct) || fillers.has(t)) return true;

  if (/^e+m+$/i.test(noPunct)) return true;
  if (/^m+$/i.test(noPunct)) return true;
  if (/^u+m+$/i.test(noPunct)) return true;
  if (/^u+h+$/i.test(noPunct)) return true;
  if (/^a+h+$/i.test(noPunct)) return true;
  if (/^o+h+$/i.test(noPunct)) return true;
  if (/^(嗯|呃|哦|啊|诶|哎|唔|额){1,5}$/.test(noPunct)) return true;

  return false;
}

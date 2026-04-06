/** 与写入 memory/YYYY-MM-DD.md 时一致：按本机时区的日历日 */
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dayKeyFromCreatedAt(iso: string): string {
  return localDateKey(new Date(iso));
}

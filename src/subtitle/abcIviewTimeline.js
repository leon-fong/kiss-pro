import { decodeHTMLEntities } from "../libs/html";

// 原始 cue 与拆分后的显示区间分别保存，迟到的说话人可能改变已有区间的边界。
export class AbcIviewTimeline {
  #cues = new Map();
  subtitles = [];

  merge(cues) {
    let changed = false;
    for (const cue of cues) {
      const start = cue.start ?? Math.round(cue.startTime * 1000);
      const end = cue.end ?? Math.round(cue.endTime * 1000);
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end <= start ||
        start < 0
      )
        continue;
      // 普通文本避免为整集上千条字幕逐一创建 DOMParser 文档。
      const raw = (cue.text || "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]*>/g, "")
        .trim();
      const text = raw.includes("&") ? decodeHTMLEntities(raw) : raw;
      const key = JSON.stringify([start, end, text]);
      if (!text || this.#cues.has(key)) continue;
      this.#cues.set(key, { start, end, text, order: this.#cues.size });
      changed = true;
    }
    if (!changed) return false;

    // 扫描起止事件，先输出 [上一个边界, 当前边界)，再应用本边界的所有变化。
    const events = [];
    for (const cue of this.#cues.values()) {
      events.push({ time: cue.start, cue }, { time: cue.end, cue });
    }
    events.sort((a, b) => a.time - b.time);
    const previous = new Map(this.subtitles.map((item) => [item.start, item]));
    const next = [];
    const active = new Set();
    let start = 0;
    for (const { time: end, cue } of events) {
      if (end > start && active.size) {
        const text = [...active]
          .sort((a, b) => a.order - b.order)
          .map((item) => item.text)
          .join("\n");
        const old = previous.get(start);
        // 保留未变区间的对象身份，管理器用它关联缓存和在途请求。
        next.push(
          old?.end === end && old.text === text
            ? old
            : { start, end, text, translation: "" }
        );
      }
      if (cue.start === end) active.add(cue);
      else active.delete(cue);
      start = end;
    }
    this.subtitles = next;
    return true;
  }
}

import { parseTimestampToMilliseconds } from "./vtt";

// 只接受实际出现过、与当前节目相符的 ABC 字幕资源。/vt/ 也是 VTT，但内容是缩略图坐标。
function isCaptionResource(url, episode) {
  try {
    const u = new URL(url);
    return (
      u.origin === "https://cdn.iview.abc.net.au" &&
      !u.search &&
      !u.hash &&
      !u.username &&
      !u.password &&
      /^\/cc\/[\w-]+\/[\w-]+\.vtt$/i.test(u.pathname) &&
      u.pathname.split("/").pop().startsWith(episode)
    );
  } catch {
    return false;
  }
}

// 只解析公开页面中声明的轨道对象，不执行脚本，也不拼接字幕地址。
function declaredCaption(source, episode) {
  if (!source.includes("srclang")) return;
  const data = source.replace(/\\"/g, '"');
  for (const match of data.matchAll(
    /\{[^{}]*"srclang"\s*:\s*"en(?:-[\w-]+)?"[^{}]*\}/gi
  )) {
    try {
      const { src, type, kind } = JSON.parse(match[0]);
      if (
        type === "text/vtt" &&
        ["captions", "subtitles"].includes(kind) &&
        isCaptionResource(src, episode)
      )
        return src;
    } catch {
      // 分块传输可能截断对象，忽略不完整的轨道声明。
    }
  }
}

// ABC 的多行都是原文，不能用把第二行当作译文的 parseBilingualVtt。
export function parseIviewVtt(source, duration) {
  const data = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!/^WEBVTT(?:[ \t]|\n)/.test(data) || /^X-TIMESTAMP-MAP/im.test(data))
    return [];
  const cues = [];
  const timing =
    /^((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})\s+-->\s+((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})(?:\s|$)/;
  for (const block of data.split(/\n[ \t]*\n+/).slice(1)) {
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
    const lines = block.trim().split("\n");
    const index = lines[0].includes("-->") ? 0 : 1;
    const match = lines[index]?.match(timing);
    if (!match) continue;
    const start = parseTimestampToMilliseconds(match[1]);
    const end = parseTimestampToMilliseconds(match[2]);
    const text = lines
      .slice(index + 1)
      .join("\n")
      .trim();
    if (end > start && text) cues.push({ start, end, text });
  }
  // 片头、分段时间轴或换源中的旧节目不能按正片时钟预翻。
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    cues.some((cue) => cue.end > duration * 1000 + 1000)
  )
    return [];
  return cues;
}

async function findCaption(episode, options) {
  // SPA 中播放器的 fetch 会留下资源记录，优先复用它，避免访问页面数据。
  const entries = performance.getEntriesByType?.("resource") || [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const { name } = entries[i];
    if (name.includes("/cc/") && isCaptionResource(name, episode)) return name;
  }
  for (const script of document.scripts) {
    if (script.src) continue;
    const src = declaredCaption(script.textContent, episode);
    if (src) return src;
  }

  // 长视频的资源记录可能被清掉，站内跳转也可能没有内联数据。
  // 只读当前节目的公开 HTML，绝不转发账号凭据或播放参数。
  const page = await fetch(window.location.pathname, options);
  if (page.ok && page.headers.get("content-type")?.startsWith("text/html")) {
    return declaredCaption(await page.text(), episode);
  }
}

export async function loadIviewVtt(video, signal) {
  const episode = window.location.pathname.split("/")[2];
  const options = {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "force-cache",
    redirect: "error",
  };
  const src = await findCaption(episode, options);
  if (!src || signal.aborted) return [];
  const response = await fetch(src, options);
  if (
    !response.ok ||
    response.headers.get("content-type")?.split(";")[0] !== "text/vtt"
  )
    return [];
  return parseIviewVtt(await response.text(), video.duration);
}

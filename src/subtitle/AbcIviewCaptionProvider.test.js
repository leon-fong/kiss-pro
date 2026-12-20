import { apiTranslate } from "../apis";
import { DEFAULT_SUBTITLE_SETTING } from "../config/setting";
import { startAbcIview } from "./AbcIviewCaptionProvider";
import { AbcIviewTimeline } from "./abcIviewTimeline";

jest.mock("../apis", () => ({ apiTranslate: jest.fn() }));

const cue = (startTime, endTime, text) => ({ startTime, endTime, text });
const options = {
  ...DEFAULT_SUBTITLE_SETTING,
  uiLang: "zh",
  hoverLookupMode: "off",
  apiSetting: { apiSlug: "selected", apiType: "Microsoft" },
  preTrans: 0,
};
const emit = (target, name) => target.dispatchEvent(new Event(name));
const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const current = () =>
  document.querySelector(".kiss-caption-window")?.textContent || "";
const menu = () => document.querySelector(".kiss-iview");
const status = () => menu().querySelector("[role=status]").textContent;
const toggle = () => menu().querySelector("button").click();
const navigate = (path) => {
  window.history.pushState({}, "", path);
  emit(window, "popstate");
};

let video, root, tracks, track, provider;
const oldResize = global.ResizeObserver;
beforeEach(() => {
  jest.useFakeTimers();
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  apiTranslate
    .mockReset()
    .mockImplementation(async ({ text }) => ({ trText: "译" + text }));
  navigate("/video/ABC1");
  document.body.innerHTML =
    '<div data-component="MediaPlayerContainer"><video data-component="MediaPlayerElement"></video></div>';
  video = document.querySelector("video");
  root = video.parentElement;
  video.currentTime = 12;
  video.getBoundingClientRect = () => ({
    width: 800,
    height: 450,
    top: 100,
    left: 10,
  });
  root.getBoundingClientRect = () => ({ top: 100, left: 10 });
  track = Object.assign(new EventTarget(), {
    kind: "subtitles",
    language: "en-AU",
    mode: "showing",
    cues: [cue(12, 14.5, "A"), cue(14.5, 16, "B")],
  });
  tracks = [track];
  const list = new EventTarget();
  tracks.addEventListener = list.addEventListener.bind(list);
  tracks.removeEventListener = list.removeEventListener.bind(list);
  tracks.dispatchEvent = list.dispatchEvent.bind(list);
  Object.defineProperty(video, "textTracks", { value: tracks });
});
afterEach(() => {
  provider?.destroy();
  provider = null;
  document.body.replaceChildren();
  jest.useRealTimers();
  global.ResizeObserver = oldResize;
});

test("overlap boundaries, markup, duplicate events and incremental updates preserve unchanged identities", () => {
  const timeline = new AbcIviewTimeline();
  const first = cue(1, 4, "<i>A</i><br>[Sighs] &amp; B");
  timeline.merge([
    first,
    first,
    cue(2, 3, "C"),
    cue(4, 4, "bad"),
    cue(NaN, 6, "bad"),
    cue(4, 5, " "),
  ]);
  const a = "A\n[Sighs] & B";
  expect(
    timeline.subtitles.map(({ start, end, text }) => [start, end, text])
  ).toEqual([
    [1000, 2000, a],
    [2000, 3000, a + "\nC"],
    [3000, 4000, a],
  ]);
  const saved = timeline.subtitles[0];
  expect(timeline.merge([first])).toBe(false);
  timeline.merge([cue(6, 7, a)]);
  expect(timeline.subtitles[0]).toBe(saved);
  expect(timeline.subtitles[3].text).toEqual(a);
});

test("half-open sync, paused late results, seek cache and no placeholders", async () => {
  let finish;
  apiTranslate.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  provider = startAbcIview(options);
  expect(current()).toBe("");
  expect(apiTranslate).toHaveBeenCalledTimes(1);
  const request = apiTranslate.mock.calls[0][0];
  expect(request).toMatchObject({
    text: "A",
    fromLang: "en",
    toLang: "zh-CN",
    docInfo: {},
    useCache: false,
  });
  video.currentTime = 14.5;
  emit(track, "cuechange");
  await tick();
  expect(current()).toBe("译B");
  request.onStreamChunk({ text: "late" });
  finish({ trText: "译A" });
  await tick();
  expect(current()).toBe("译B");
  video.currentTime = 16;
  emit(video, "timeupdate");
  expect(current()).toBe("");
  video.currentTime = 12.5;
  emit(video, "seeked");
  expect(current()).toBe("译A");
  expect(apiTranslate).toHaveBeenCalledTimes(2);
});

test("only selected English captions, late tracks, CC off, disable and re-enable", async () => {
  tracks.splice(
    0,
    1,
    { kind: "metadata", language: "en", mode: "showing" },
    { kind: "captions", language: "fr", mode: "showing" }
  );
  provider = startAbcIview(options);
  expect(status()).toBe("正在读取字幕");
  jest.advanceTimersByTime(8100);
  expect(status()).toBe("未找到英文字幕");
  track.mode = "disabled";
  tracks.push(track);
  emit(tracks, "addtrack");
  expect(status()).toContain("English");
  expect(apiTranslate).not.toHaveBeenCalled();
  track.mode = "showing";
  emit(tracks, "change");
  await tick();
  expect(current()).toBe("译A");
  track.mode = "disabled";
  emit(tracks, "change");
  expect(current()).toBe("");
  expect(apiTranslate.mock.calls[0][0].signal.aborted).toBe(true);
  emit(video, "seeked");
  expect(apiTranslate).toHaveBeenCalledTimes(1);
  track.mode = "showing";
  emit(tracks, "change");
  await tick();
  expect(current()).toBe("译A");
  toggle();
  expect(track.mode).toBe("showing");
  expect(current()).toBe("");
  emit(document, "fullscreenchange");
  emit(video, "play");
  emit(video, "seeked");
  expect(apiTranslate).toHaveBeenCalledTimes(2);
});

test("Shaka visible-only CC updates, gaps, cache and safe text", async () => {
  track.cues = [];
  const region = document.createElement("div");
  region.className = "shaka-text-container";
  root.append(region);
  provider = startAbcIview({ ...options, hoverLookupMode: "on" });
  for (let i = 0; i < 10; i++) {
    region.textContent = "line " + i;
    await tick();
    expect(current()).toBe("译line " + i);
  }
  region.textContent = "";
  await tick();
  expect(current()).toBe("");
  region.textContent = "line 2";
  await tick();
  expect(current()).toBe("译line 2");
  expect(apiTranslate).toHaveBeenCalledTimes(10);
  region.textContent = "<img src=x>";
  await tick();
  expect(current()).toContain("<img src=x>");
  expect(root.querySelector("img")).toBeNull();
  expect(root.querySelectorAll(".kiss-caption-window p")).toHaveLength(1);
  toggle();
  expect(region.textContent).toBe("<img src=x>");
});

test("current-only active cues recover from unreadable, manual start, no service, retry failed only", async () => {
  track.cues = null;
  provider = startAbcIview({ ...options, apiSetting: null });
  expect(status()).toContain("配置");
  provider.update({ ...options, autoTranslate: false });
  expect(apiTranslate).not.toHaveBeenCalled();
  toggle();
  jest.advanceTimersByTime(8100);
  expect(status()).toContain("无法读取");
  apiTranslate.mockRejectedValueOnce(new Error("test"));
  track.activeCues = [cue(10, 15, "late")];
  emit(track, "cuechange");
  await tick();
  expect(status()).toContain("失败");
  expect(current()).toBe("");
  emit(video, "seeked");
  expect(apiTranslate).toHaveBeenCalledTimes(1);
  menu().querySelectorAll("button")[1].click();
  await tick();
  expect(current()).toBe("译late");
  expect(apiTranslate).toHaveBeenCalledTimes(2);
});

test("styles and full screen repaint without new requests, small players hide only translation", async () => {
  provider = startAbcIview(options);
  await tick();
  const paper = root.querySelector(".kiss-caption-paper");
  expect(paper.style.top).toBe("22.5px");
  expect(paper.style.width).toBe("640px");
  provider.update({
    ...options,
    blurTranslation: true,
    isBilingual: false,
    translationStyle: "color:red",
  });
  const p = paper.querySelector("p");
  expect(p.style.filter).toContain("blur");
  expect(p.style.color).toBe("red");
  emit(p, "pointerenter");
  expect(p.style.filter).toBe("");
  emit(p, "pointerleave");
  expect(p.style.filter).toContain("blur");
  video.getBoundingClientRect = () => ({
    width: 180,
    height: 100,
    top: 0,
    left: 0,
  });
  emit(document, "fullscreenchange");
  expect(paper.style.visibility).toBe("hidden");
  expect(apiTranslate).toHaveBeenCalledTimes(1);
});

test("configuration, navigation and video replacement retire old sessions", async () => {
  provider = startAbcIview(options);
  await tick();
  provider.update({ ...options, toLang: "fr" });
  expect(apiTranslate.mock.calls[0][0].signal.aborted).toBe(true);
  expect(apiTranslate.mock.calls[1][0].toLang).toBe("fr");
  toggle();
  navigate("/video/NEW2");
  await tick();
  expect(current()).toBe("译A");
  const replacement = video.cloneNode();
  Object.defineProperty(replacement, "textTracks", { value: tracks });
  replacement.currentTime = 14.5;
  video.replaceWith(replacement);
  await tick();
  expect(current()).toBe("译B");
  expect(root.querySelectorAll(".kiss-iview")).toHaveLength(1);
  navigate("/");
  expect(menu()).toBeNull();
  expect(root.querySelector(".kiss-caption-container")).toBeNull();
  expect(track.mode).toBe("showing");
});

test("homepage, live and unrelated video are ignored", () => {
  navigate("/");
  provider = startAbcIview(options);
  expect(menu()).toBeNull();
  Object.defineProperty(video, "duration", {
    value: Infinity,
    configurable: true,
  });
  navigate("/video/LIVE");
  expect(menu()).toBeNull();
  video.removeAttribute("data-component");
  navigate("/video/OTHER");
  expect(menu()).toBeNull();
  expect(apiTranslate).not.toHaveBeenCalled();
});

describe("ABC full WebVTT on an empty Shaka track", () => {
  const originalFetch = global.fetch;
  const originalEntries = performance.getEntriesByType;
  const vtt =
    "WEBVTT\n\n00:00:12.000 --> 00:00:14.500\nA\n\n00:00:14.500 --> 00:00:16.000\nB\n\n00:00:40.000 --> 00:00:42.000\nC";
  const response = {
    ok: true,
    headers: { get: () => "text/vtt" },
    text: async () => vtt,
  };
  const settle = async () => {
    await tick();
    await tick();
    await tick();
  };
  beforeEach(() => {
    Object.defineProperty(video, "duration", { value: 60 });
    track.cues = [];
    performance.getEntriesByType = () => [
      { name: "https://cdn.iview.abc.net.au/cc/dr/ABC1_example.vtt" },
    ];
    global.fetch = jest.fn().mockResolvedValue(response);
  });
  afterEach(() => {
    global.fetch = originalFetch;
    performance.getEntriesByType = originalEntries;
  });

  test("waits for English CC, prioritizes current cue and pretranslates only inside the window", async () => {
    track.mode = "disabled";
    provider = startAbcIview({ ...options, preTrans: 5 });
    expect(fetch).not.toHaveBeenCalled();
    track.mode = "showing";
    emit(tracks, "change");
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(apiTranslate.mock.calls.map(([args]) => args.text)).toEqual([
      "A",
      "B",
    ]);
    expect(current()).toBe("译A");
    video.currentTime = 14.5;
    emit(video, "timeupdate");
    expect(current()).toBe("译B");
    expect(apiTranslate).toHaveBeenCalledTimes(2);
    video.currentTime = 16;
    emit(video, "timeupdate");
    expect(current()).toBe("");
  });

  test("holds the next cached translation until the Shaka caption actually changes", async () => {
    const region = document.createElement("div");
    region.className = "shaka-text-container";
    region.textContent = "A";
    root.append(region);
    provider = startAbcIview({ ...options, preTrans: 5 });
    await settle();
    expect(current()).toBe("译A");
    video.currentTime = 14.6;
    emit(video, "timeupdate");
    expect(current()).toBe("");
    region.textContent = "B";
    await tick();
    expect(current()).toBe("译B");
    region.textContent = "";
    await tick();
    expect(current()).toBe("");
    expect(apiTranslate).toHaveBeenCalledTimes(2);
  });

  test("closing CC aborts a pending VTT read, even if the response arrives afterwards", async () => {
    let finish;
    global.fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    provider = startAbcIview(options);
    await tick();
    track.mode = "disabled";
    emit(tracks, "change");
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    finish(response);
    await settle();
    expect(apiTranslate).not.toHaveBeenCalled();
    expect(current()).toBe("");
  });

  test("network failure falls back to the visible cue once, without background retries", async () => {
    global.fetch.mockRejectedValueOnce(new Error("offline"));
    const region = document.createElement("div");
    region.className = "shaka-text-container";
    region.textContent = "A";
    root.append(region);
    provider = startAbcIview(options);
    await settle();
    emit(video, "timeupdate");
    emit(video, "seeked");
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(current()).toBe("译A");
    expect(apiTranslate).toHaveBeenCalledTimes(1);
  });
});

test("the KISS logo follows the ABC control group across delayed mount and replacement", async () => {
  provider = startAbcIview(options);
  const entry = menu();
  const summary = entry.querySelector("summary");
  expect(summary.querySelector("svg")).toBeTruthy();
  expect(summary.textContent).toBe("");
  expect(summary.getAttribute("aria-label")).toMatch(/KISS/);
  const group = document.createElement("div");
  group.setAttribute("aria-label", "Media Display Controls");
  group.innerHTML =
    '<div><span><button><svg data-component="Settings"></svg></button></span></div><button>PiP</button><button>Fullscreen</button>';
  const replacement = group.cloneNode(true);
  root.append(group);
  await tick();
  expect(group.firstElementChild).toBe(entry);
  expect(
    entry.nextElementSibling.querySelector('[data-component="Settings"]')
  ).toBeTruthy();
  summary.click();
  expect(entry.open).toBe(true);
  summary.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
  );
  expect(entry.open).toBe(false);
  group.replaceWith(replacement);
  await tick();
  expect(replacement.firstElementChild).toBe(entry);
  expect(root.querySelectorAll(".kiss-iview")).toHaveLength(1);
  provider.destroy();
  provider = null;
  replacement.remove();
  await tick();
  expect(menu()).toBeNull();
});

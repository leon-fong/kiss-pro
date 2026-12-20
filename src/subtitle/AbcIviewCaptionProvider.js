import { newI18n } from "../config/i18n";
import { isSameStorageValue } from "../libs/storageEquality";
import { BilingualSubtitleManager } from "./BilingualSubtitleManager";
import { loadIviewVtt } from "./abcIviewVtt";
import { AbcIviewTimeline } from "./abcIviewTimeline";
import { createIviewMenu, positionTranslation } from "./abcIviewPlayer";

const PLAYER = '[data-component="MediaPlayerContainer"]';
const VIDEO = PLAYER + ' video[data-component="MediaPlayerElement"]';
const CAPTIONS = ".shaka-text-container";
const normalizeText = (text) => text.replace(/\s+/g, " ").trim();
const TRACK_EVENTS = ["addtrack", "removetrack", "change"];
const VIDEO_EVENTS = [
  "loadedmetadata",
  "durationchange",
  "loadstart",
  "emptied",
  "ended",
  "play",
];
const isEnglish = (track) =>
  ["captions", "subtitles"].includes(track.kind) &&
  (/^en(?:g)?(?:-|$)/i.test(track.language) ||
    (!track.language && /^English\b/i.test(track.label)));

// 仅将影响翻译的配置纳入会话，修改样式不重发请求。
const translationKeys = [
  "apiSetting",
  "toLang",
  "termsList",
  "terms",
  "aiTerms",
  "prompts",
  "promptSlug",
  "translateVariants",
  "parseLatex",
  "terminologyTables",
];

class IviewPlayer {
  constructor(video, setting, manual) {
    this.video = video;
    this.container = video.closest(PLAYER);
    this.source = video.currentSrc || video.src;
    this.manual = manual;
    this.setting = setting;
    this.track = null;
    this.menu = createIviewMenu(
      this.container,
      () => {
        this.manual = !this.enabled;
        this.refresh();
      },
      () => {
        if (this.state === "unreadable") {
          // 只有用户明确重试才允许重新获取失败的时间轴。
          this.vttController?.abort();
          this.vttController = null;
          clearTimeout(this.vttGrace);
        }
        if (this.failed) {
          this.failed = false;
          this.manager?.retryFailedTranslations();
        }
        this.waiting = true;
        this.refresh();
      }
    );
    this.waiting = true;
    this.resize = new ResizeObserver(this.position);
    this.resize.observe(this.container);
    this.resize.observe(video);
    this.overlay = new MutationObserver(this.position);
    this.overlay.observe(this.container, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-visible"],
    });
    document.addEventListener("fullscreenchange", this.position);
    for (const name of TRACK_EVENTS)
      video.textTracks.addEventListener(name, this.refresh);
    for (const name of ["seeking", "seeked", "timeupdate"])
      video.addEventListener(name, this.sync);
    this.captionObserver = new MutationObserver(this.sync);
    this.refresh();
  }

  get enabled() {
    return this.manual ?? this.setting.autoTranslate;
  }

  update(setting) {
    const reset = translationKeys.some(
      (key) => !isSameStorageValue(this.setting[key], setting[key])
    );
    this.setting = setting;
    if (reset) this.stop();
    else this.manager?.updateSetting(setting);
    this.refresh();
  }

  position = () => this.manager?.reposition();

  show(state) {
    if (
      this.state === state &&
      this.language === this.setting.uiLang &&
      this.lastEnabled === this.enabled
    )
      return;
    this.state = state;
    this.language = this.setting.uiLang;
    this.lastEnabled = this.enabled;
    const language = this.setting.uiLang === "zh" ? "zh" : "en";
    this.menu.update(newI18n(language), state, this.enabled);
  }

  stop() {
    this.track?.removeEventListener("cuechange", this.sync);
    this.track = null;
    this.vttController?.abort();
    this.vttController = null;
    clearTimeout(this.vttGrace);
    this.pendingVtt = false;
    this.hasVtt = false;
    this.manager?.destroy();
    this.manager = null;
    this.failed = false;
    this.timeline = new AbcIviewTimeline();
    this.cueCount = 0;
    this.screenCache = new Map();
    this.visibleText = "";
    this.captionObserver.disconnect();
    this.region = null;
    clearTimeout(this.timer);
    this.timer = null;
  }

  refresh = () => {
    const english = Array.from(this.video.textTracks).filter(isEnglish);
    const selected = english.find((track) => track.mode === "showing");
    const track =
      this.enabled && this.setting.apiSetting ? selected || null : null;
    if (track !== this.track) {
      this.stop();
      this.waiting = true;
      this.track = track;
      track?.addEventListener("cuechange", this.sync);
    }
    if (this.waiting && !this.timer) {
      // 超时仅更新菜单，不停止监听。空白对白时段不能当成读轨失败。
      this.timer = setTimeout(() => {
        this.waiting = false;
        this.timer = null;
        this.refresh();
      }, 8000);
    }
    if (!this.enabled) return this.show("off");
    if (!this.setting.apiSetting) return this.show("service");
    if (!english.length) return this.show(this.waiting ? "loading" : "missing");
    if (!selected) return this.show("choose");
    this.sync();
  };

  async readVtt(track) {
    const controller = new AbortController();
    this.vttController = controller;
    this.pendingVtt = true;
    // 给缓存命中留出时间，避免当前句重复付费。慢请求期间允许屏幕字幕接管。
    const resume = () => {
      if (controller.signal.aborted || this.track !== track) return;
      this.pendingVtt = false;
      this.sync();
    };
    const timer = setTimeout(resume, 1200);
    this.vttGrace = timer;
    try {
      const cues = await loadIviewVtt(this.video, controller.signal);
      if (
        controller.signal.aborted ||
        this.track !== track ||
        track.mode !== "showing" ||
        this.timeline.subtitles.length
      )
        return;
      if (this.timeline.merge(cues)) {
        this.hasVtt = true;
        for (const item of this.timeline.subtitles) {
          item.translation = this.screenCache.get(item.text) || "";
        }
      }
    } catch {
      // 网络和解析错误降级到屏幕字幕。保留本次尝试标记，避免 timeupdate 重试。
    } finally {
      clearTimeout(timer);
      resume();
    }
  }

  sync = (event) => {
    const track = this.track;
    if (!track || track.mode !== "showing") return;
    // 屏幕字幕仅在 DOM 变化时读 innerText，避免每帧触发布局计算。
    const region = this.region?.isConnected
      ? this.region
      : this.container.querySelector(CAPTIONS);
    const sameRegion = region && region === this.region;
    if (region !== this.region) {
      this.captionObserver.disconnect();
      this.region = region;
      if (region)
        this.captionObserver.observe(region, {
          subtree: true,
          childList: true,
          characterData: true,
        });
    }
    let changed = false;
    try {
      // 完整轨只在长度变化时重新扫描，增量轨还可能仅提供 activeCues。
      const cues = track.cues;
      if (
        event?.type === "timeupdate" &&
        sameRegion &&
        !this.timeline.subtitles.length &&
        !cues?.length &&
        !track.activeCues?.length
      )
        return;
      if (
        cues?.length &&
        (this.cueCount !== cues.length || event?.type === "seeked")
      ) {
        changed = this.timeline.merge(Array.from(cues));
        this.cueCount = cues.length;
      }
      if (track.activeCues?.length)
        changed = this.timeline.merge(Array.from(track.activeCues)) || changed;
    } catch {
      if (!region) {
        this.manager?.destroy();
        this.manager = null;
        this.visibleText = "";
        this.show("unreadable");
        return;
      }
    }

    // 原生轨有时间轴时不额外请求，Shaka 仅暴露开关时才查找整集 WebVTT。
    if (
      !this.timeline.subtitles.length &&
      !this.vttController &&
      Number.isFinite(this.video.duration) &&
      this.video.duration > 0
    ) {
      this.readVtt(track);
    }
    if (this.pendingVtt && !this.timeline.subtitles.length && !this.visibleText)
      return this.show("loading");

    // Shaka UI 模式的英文轨可能只是开关。仅观察它的原生字幕区，不读取页面其他文字。
    const visibleOnly = !this.timeline.subtitles.length;
    if (!this.manager || this.visibleOnly !== visibleOnly) {
      this.manager?.destroy();
      this.visibleOnly = visibleOnly;
      this.manager = new BilingualSubtitleManager({
        videoEl: this.video,
        formattedSubtitles: this.timeline.subtitles,
        nativeCaptions: {
          container: this.container,
          visibleOnly,
          isSelected: () => track.mode === "showing" && this.track === track,
          // 实测 Shaka 在 cue 边界处仍可短暂显示上一句。只延迟显示，不阻塞预翻。
          matchesText: (text) =>
            !this.hasVtt ||
            !this.region ||
            normalizeText(this.region.innerText ?? this.region.textContent) ===
              normalizeText(text),
          position: (paper) =>
            positionTranslation(this.video, this.container, paper),
        },
        setting: {
          ...this.setting,
          fromLang: "en",
          docInfo: {},
          onTranslationComplete: ({ text, translation }) => {
            if (visibleOnly) this.screenCache.set(text, translation);
          },
          onTranslationError: () => {
            this.failed = true;
            this.show("failed");
          },
        },
      });
      this.manager.start();
    } else if (changed)
      this.manager.replaceNativeCaptions(this.timeline.subtitles);

    if (!visibleOnly) {
      // Shaka 文字切换通常比 video.timeupdate 更及时。仍由同一个时钟判定当前句。
      if (
        event?.type === "cuechange" ||
        Array.isArray(event) ||
        (!sameRegion && region)
      )
        this.manager.refreshNativeCaption();
    } else {
      const text =
        this.video.seeking || event?.type === "seeking"
          ? ""
          : (region?.innerText ?? region?.textContent ?? "").trim();
      if (this.visibleText !== text) {
        this.visibleText = text;
        // 每次文字变化都换对象，旧流式回调即使同文也不能覆盖新条目。
        const item = { text, translation: this.screenCache.get(text) || "" };
        this.manager.replaceNativeCaptions(text ? [item] : []);
      }
      if (!region && !this.failed)
        return this.show(this.waiting ? "loading" : "unreadable");
    }
    const state = this.failed ? "failed" : "active";
    this.show(state);
  };

  destroy() {
    this.stop();
    this.menu.remove();
    this.resize.disconnect();
    this.overlay.disconnect();
    document.removeEventListener("fullscreenchange", this.position);
    for (const name of TRACK_EVENTS)
      this.video.textTracks.removeEventListener(name, this.refresh);
    for (const name of ["seeking", "seeked", "timeupdate"])
      this.video.removeEventListener(name, this.sync);
  }
}

export function startAbcIview(initialSetting) {
  let player, episode, manual;
  let setting = initialSetting;
  const scan = (event) => {
    const path = window.location.pathname;
    const video =
      /^\/video\/[\w-]+\/?$/.test(path) && document.querySelector(VIDEO);
    const source = video && (video.currentSrc || video.src);
    const inactive =
      !video ||
      video.ended ||
      video.duration === Infinity ||
      video.streamType === "live";
    const nextEpisode =
      episode !== path ||
      (video &&
        player?.video === video &&
        player.source &&
        source &&
        source !== player.source);
    if (nextEpisode) manual = undefined;
    if (
      player &&
      (nextEpisode ||
        player.video !== video ||
        inactive ||
        (event?.type === "emptied" && event.target === video) ||
        player.container !== video.closest(PLAYER))
    ) {
      if (!nextEpisode) manual = player.manual;
      player.destroy();
      player = null;
    }
    episode = path;
    if (inactive || event?.type === "emptied") return;
    if (!player) player = new IviewPlayer(video, setting, manual);
    else if (!event || event.target === video) {
      if (source) player.source = source;
      player.refresh();
    }
  };

  // 监听播放器挂载与 SPA 换集；字幕文字由局部观察器处理，避免 KISS 重绘触发自循环。
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          (record.type === "attributes" &&
            record.target.matches("video, source")) ||
          [...record.addedNodes, ...record.removedNodes].some(
            (node) =>
              node.nodeType === 1 &&
              (node.matches("video, " + CAPTIONS) ||
                node.querySelector("video, " + CAPTIONS))
          )
      )
    )
      scan();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src"],
  });
  for (const name of VIDEO_EVENTS) document.addEventListener(name, scan, true);
  window.addEventListener("popstate", scan);
  window.navigation?.addEventListener("currententrychange", scan);
  scan();
  return {
    update(next) {
      setting = next;
      player?.update(next);
    },
    destroy() {
      observer.disconnect();
      for (const name of VIDEO_EVENTS)
        document.removeEventListener(name, scan, true);
      window.removeEventListener("popstate", scan);
      window.navigation?.removeEventListener("currententrychange", scan);
      player?.destroy();
    },
  };
}

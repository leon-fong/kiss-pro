import { normalizeSubtitleLayouts } from "../config/subtitleLayout";
import { subscribeStorageInvalidation } from "../libs/storageEvents";
import { terminologyWarningHandler } from "../libs/terminologyWarning";
import { loadTerminologySnapshot } from "../libs/terminologyStorage";
import { YouTubeInitializer } from "./YouTubeCaptionProvider.js";
import { supportsAbcIview } from "../config/client.js";
import { browser } from "../libs/browser.js";
import { startAbcIview } from "./AbcIviewCaptionProvider.js";
import { availableApiForScene } from "../config/serviceSelection.js";
import { DEFAULT_SUBTITLE_SETTING } from "../config/setting.js";
import { STOKEY_SETTING, TERMINOLOGY_INDEX } from "../config/storage.js";
import { logger } from "../libs/log.js";
import { injectJs, INJECTOR } from "../injectors/index.js";
import { saveEdit, getSettingWithDefault } from "../libs/storage.js";
import { setIconStyleSnapshot } from "../styles/iconStyleStore.js";

/** Persist only the subtitle position against the latest stored settings. */
export function persistSubtitlePosition(positionRatio) {
  return saveEdit(STOKEY_SETTING, (currentSetting) => ({
    ...currentSetting,
    subtitleSetting: {
      ...(currentSetting.subtitleSetting || DEFAULT_SUBTITLE_SETTING),
      positionRatio,
    },
  }))
    .then(() => undefined)
    .catch((err) => {
      logger.child("subtitle").warn("save subtitle position failed", err);
    });
}

export function persistYouTubeLayout(youtube) {
  return saveEdit(STOKEY_SETTING, (current) => {
    const subtitleSetting = current.subtitleSetting || DEFAULT_SUBTITLE_SETTING;
    return {
      ...current,
      subtitleSetting: {
        ...subtitleSetting,
        layoutBySite: normalizeSubtitleLayouts({
          ...subtitleSetting.layoutBySite,
          youtube,
        }),
      },
    };
  }).catch(() => logger.child("subtitle").warn("save subtitle layout failed"));
}

// 仅同步持久设置发生变化的外观字段，避免保存位置、切换焦点时冲掉本集临时选项。
function watchAppearance(initial, apply) {
  let previous = initial;
  let version = 0;
  const unsubscribe = subscribeStorageInvalidation(STOKEY_SETTING, async () => {
    const request = ++version;
    try {
      const { subtitleSetting: next } = await getSettingWithDefault();
      if (version !== request) return;
      const patch = {};
      for (const key of [
        "isBilingual",
        "blurTranslation",
        "displayOrder",
        "originStyle",
        "translationStyle",
        "windowStyle",
      ]) {
        if (previous[key] !== next[key]) patch[key] = next[key];
      }
      if (previous.layoutBySite?.youtube !== next.layoutBySite?.youtube) {
        patch.layoutBySite = normalizeSubtitleLayouts(next.layoutBySite);
      }
      previous = next;
      if (Object.keys(patch).length) apply(patch);
    } catch {
      logger.child("subtitle").warn("subtitle appearance unavailable");
    }
  });
  return () => {
    version++;
    unsubscribe();
  };
}

// 未使用术语表时保持同步启动，避免错过 YouTube 播放器初始化。
function resolveOptions(setting, subtitleSetting, apiSetting, segmentationApi) {
  const sources = [subtitleSetting, apiSetting, segmentationApi].filter(
    Boolean
  );
  const options = {
    ...subtitleSetting,
    terminologyTables: [],
    onTerminologyWarning: terminologyWarningHandler(setting.uiLang),
    apiSetting,
    transApis: setting.transApis || [],
    prompts: setting.prompts,
    uiLang: setting.uiLang,
    translateVariants: setting.translateVariants ?? true,
    parseLatex: setting.parseLatex ?? false,
  };
  if (!sources.some((source) => source.termsList?.length)) return options;
  return loadTerminologySnapshot(sources).then((terminologyTables) => ({
    ...options,
    terminologyTables,
  }));
}

let disposeAbc;
function watchAbc(initial) {
  disposeAbc?.();
  let provider;
  let revision = 0;
  const apply = async (settingPromise) => {
    const current = ++revision;
    try {
      const setting = await settingPromise;
      if (current !== revision) return;
      const subtitle = {
        ...DEFAULT_SUBTITLE_SETTING,
        ...setting.subtitleSetting,
      };
      if (!subtitle.enabled || subtitle.abcIviewEnabled !== true) {
        provider?.destroy();
        provider = null;
        return;
      }
      const api = availableApiForScene(
        subtitle,
        setting.transApis || [],
        "translate"
      );
      const options = await resolveOptions(setting, subtitle, api);
      if (current !== revision) return;
      if (provider) provider.update(options);
      else provider = startAbcIview(options);
    } catch {
      if (current !== revision) return;
      provider?.destroy();
      provider = null;
      logger.child("subtitle").warn("ABC subtitle settings unavailable");
    }
  };
  const changed = (changes, area) => {
    if (
      area === "local" &&
      Object.keys(changes).some(
        (key) =>
          key === STOKEY_SETTING ||
          key === TERMINOLOGY_INDEX ||
          key.startsWith("kiss_terminology_table:")
      )
    )
      apply(getSettingWithDefault());
  };
  const dispose = (event) => {
    revision++;
    provider?.destroy();
    provider = null;
    // 从浏览器的后退缓存恢复时重新读取配置。
    if (event?.persisted) {
      window.addEventListener(
        "pageshow",
        () => watchAbc(getSettingWithDefault()),
        { once: true }
      );
    }
    browser?.storage?.onChanged?.removeListener(changed);
    window.removeEventListener("pagehide", dispose);
  };
  disposeAbc = dispose;
  browser?.storage?.onChanged?.addListener(changed);
  window.addEventListener("pagehide", dispose);
  return apply(initial);
}

export async function runSubtitle({ href, setting, isUserscript }) {
  try {
    setIconStyleSnapshot(setting.iconStyle);
    const { origin } = new URL(href);
    if (
      origin === "https://iview.abc.net.au" &&
      !isUserscript &&
      supportsAbcIview()
    ) {
      return watchAbc(setting);
    }
    if (origin !== "https://www.youtube.com") return;
    const subtitle = setting.subtitleSetting || DEFAULT_SUBTITLE_SETTING;
    if (!subtitle.enabled) return;
    // ABC 只读原生 CC，请求和音频桥接脚本仅限 YouTube。
    injectJs(INJECTOR.subtitle, "kiss-translator-inject-subtitle-js");
    const apis = setting.transApis || [];
    const api = availableApiForScene(subtitle, apis, "translate");
    if (!api) throw new Error("没有可用的字幕翻译接口");
    const segmentationApi = apis.find(
      (item) => item.apiSlug === subtitle.segSlug
    );
    const options = resolveOptions(setting, subtitle, api, segmentationApi);
    YouTubeInitializer({
      ...(options.then ? await options : options),
      apiSlug: api.apiSlug,
      onSubtitlePositionChange: persistSubtitlePosition,
      onSubtitleLayoutChange: persistYouTubeLayout,
      watchAppearance: (apply) => watchAppearance(subtitle, apply),
    });
  } catch (err) {
    logger.child("subtitle").error("start subtitle provider failed", err);
  }
}

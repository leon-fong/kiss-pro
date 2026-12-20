// 暂无本地化的界面语言沿用英文，避免在播放器里显示内部键名。
const label = (zh, en) => ({
  zh,
  en,
  zh_TW: en,
  ja: en,
  ko: en,
  tr: en,
  vi: en,
});

export const ABC_IVIEW_I18N = {
  abc_iview_help: label(
    "播放点播节目后，请在播放器的 CC 菜单选择 English。此播放器仅支持原生字幕与顶部译文。",
    "For on-demand shows, select English in the player’s CC menu. Only native captions with translations at the top are supported."
  ),
  abc_iview_choose: label("请在 CC 中选择 English", "Select English in CC"),
  abc_iview_loading: label("正在读取字幕", "Reading captions"),
  abc_iview_missing: label("未找到英文字幕", "No English captions found"),
  abc_iview_unreadable: label(
    "无法读取此节目的字幕",
    "Cannot read captions for this episode"
  ),
  abc_iview_service: label(
    "请先配置字幕翻译服务",
    "Set up a subtitle translation service first"
  ),
  abc_iview_failed: label("翻译失败", "Translation failed"),
  abc_iview_retry: label("重试", "Retry"),
  abc_iview_start: label("开始翻译", "Start translation"),
  abc_iview_stop: label("停止翻译", "Stop translation"),
  abc_iview_active: label("正在翻译英文字幕", "Translating English captions"),
  abc_iview_off: label("本集翻译已关闭", "Translation off for this episode"),
};

// ABC 保留原生 CC，当前无法独立隐藏其原文。其他站点的偏好随配置原样保留。
export function normalizeSubtitleLayouts(layouts) {
  return {
    ...(layouts && typeof layouts === "object" && !Array.isArray(layouts)
      ? layouts
      : {}),
    youtube: layouts?.youtube === "split" ? "split" : "stacked",
    abcIview: "split",
  };
}

export function subtitleLayoutOptions(i18n) {
  return ["stacked", "split"].map((value) => ({
    value,
    label: i18n("subtitle_layout_" + value),
  }));
}

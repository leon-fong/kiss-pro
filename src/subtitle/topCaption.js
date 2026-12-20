// 两站共用可见画面的坐标系。按视频实际比例排除 contain 留下的黑边。
export function positionTopCaption(video, container, paper, header, original) {
  const box = video.getBoundingClientRect();
  const parent = container.getBoundingClientRect();
  let { width, height } = box;
  if (
    video.videoWidth &&
    video.videoHeight &&
    getComputedStyle(video).objectFit === "contain"
  ) {
    const ratio = Math.min(
      width / video.videoWidth,
      height / video.videoHeight
    );
    width = video.videoWidth * ratio;
    height = video.videoHeight * ratio;
  }
  const y = box.top + (box.height - height) / 2;
  const top = Math.max(
    y + height * 0.05,
    header ? header.getBoundingClientRect().bottom + 8 : y
  );
  Object.assign(paper.style, {
    top: `${top - parent.top}px`,
    left: `${box.left - parent.left + box.width / 2}px`,
    width: `${width * 0.8}px`,
  });
  // ABC 的原生 CC 没有固定高度。YouTube 还需检查用户拖到上方的原文窗口。
  const bottom = original?.getBoundingClientRect();
  const limit = Math.min(
    y + height * 0.55,
    bottom?.height ? bottom.top - 8 : Infinity
  );
  paper.style.visibility =
    width < 220 || height < 120 || top + paper.offsetHeight > limit
      ? "hidden"
      : "visible";
}

// YouTube 标题和按钮只在控制层显示时占用顶部。暂停时也要响应布局和全屏变化。
export function mountYouTubeTranslation(video, bottomPaper) {
  const container = bottomPaper.parentElement;
  const player =
    video.closest(".html5-video-player") || container.parentElement;
  const paper = document.createElement("div");
  paper.className = "kiss-caption-paper kiss-caption-top";
  paper.style.cssText =
    "position:absolute;transform:translateX(-50%);text-align:center;container-type:inline-size;z-index:50;pointer-events:none;display:none";
  const caption = document.createElement("div");
  caption.className = "kiss-caption-window";
  paper.append(caption);
  container.append(paper);
  const position = () => {
    if (paper.style.display === "none") return;
    const header =
      !player.classList.contains("ytp-autohide") &&
      player.querySelector(
        ".ytp-chrome-top, .ytp-title, .ytp-chrome-top-buttons"
      );
    positionTopCaption(video, container, paper, header, bottomPaper);
  };
  const controls = new MutationObserver(position);
  controls.observe(player, {
    attributes: true,
    attributeFilter: ["class"],
    childList: true,
  });
  const resize =
    typeof ResizeObserver === "function" ? new ResizeObserver(position) : null;
  for (const node of [video, container, paper, bottomPaper])
    resize?.observe(node);
  video.addEventListener("loadedmetadata", position);
  window.addEventListener("resize", position);
  document.addEventListener("fullscreenchange", position);
  return {
    paper,
    caption,
    position,
    destroy() {
      controls.disconnect();
      resize?.disconnect();
      video.removeEventListener("loadedmetadata", position);
      window.removeEventListener("resize", position);
      document.removeEventListener("fullscreenchange", position);
      paper.remove();
    },
  };
}

import { positionTopCaption } from "./topCaption";
import { createLogoSVG } from "../libs/svg";

// ABC 的顶部标题随 PlayerOverlay 一起隐藏，底部进度条不参与顶部定位。
export function positionTranslation(video, container, paper) {
  const header = container.querySelector(
    '[data-component="PlayerOverlay"][data-visible="true"] [class*="PlayerOverlay_top"]'
  );
  positionTopCaption(video, container, paper, header);
}

export function createIviewMenu(container, onToggle, onRetry) {
  const menu = document.createElement("details");
  menu.className = "kiss-iview notranslate";
  menu.style.cssText =
    "position:relative;flex:0 0 40px;width:40px;height:40px;z-index:52;color:white;font:14px/1.5 system-ui";
  const summary = document.createElement("summary");
  summary.style.cssText =
    "display:grid;place-items:center;width:40px;height:40px;cursor:pointer;list-style:none";
  summary.append(createLogoSVG({ width: "30", height: "30" }));
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:absolute;right:0;bottom:calc(100% + 16px);width:max-content;max-width:min(280px,60vw);white-space:normal;text-align:right;background:#111e;border-radius:8px;padding:10px";
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  const button = (handler) => {
    const el = document.createElement("button");
    el.type = "button";
    el.style.cssText =
      "font:inherit;background:#fff;color:#161616;border:0;border-radius:5px;padding:4px 10px;margin:6px 0 2px 6px;cursor:pointer";
    el.onclick = handler;
    return el;
  };
  const toggle = button(onToggle);
  const retry = button(onRetry);
  panel.append(status, toggle, retry);
  menu.append(summary, panel);
  for (const event of ["click", "keydown", "pointerdown"]) {
    menu.addEventListener(event, (e) => e.stopPropagation());
  }
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      menu.open = false;
      summary.focus();
    }
  });
  const dismiss = (event) => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  };
  container.addEventListener("pointerdown", dismiss, true);

  // Settings 位于多层菜单包装内。插到整个包装前，让 ABC 管理控件的显隐和间距。
  let anchor;
  const place = () => {
    // 字幕内容也会触发 childList，工具栏没有重建时无需重新查询播放器。
    if (
      anchor &&
      menu.nextElementSibling === anchor &&
      container.contains(anchor)
    )
      return;
    const group = container.querySelector(
      '[aria-label="Media Display Controls"]'
    );
    const settings = group?.querySelector('[data-component="Settings"]');
    anchor = settings;
    while (anchor && anchor.parentElement !== group)
      anchor = anchor.parentElement;
    if (anchor) {
      if (menu.nextElementSibling === anchor) return;
      Object.assign(menu.style, {
        position: "relative",
        bottom: "",
        right: "",
      });
      group.insertBefore(menu, anchor);
    } else if (menu.parentElement !== container) {
      // 等待延迟挂载或全屏重建的工具栏，临时入口仍支持键盘操作。
      Object.assign(menu.style, {
        position: "absolute",
        bottom: "72px",
        right: "2%",
      });
      container.append(menu);
    }
  };
  place();
  const observer = new MutationObserver(place);
  observer.observe(container, { childList: true, subtree: true });
  return {
    remove() {
      observer.disconnect();
      container.removeEventListener("pointerdown", dismiss, true);
      menu.remove();
    },
    update(i18n, state, enabled) {
      const message = i18n("abc_iview_" + state);
      if (status.textContent !== message) {
        status.textContent = message;
        summary.title = message;
        summary.setAttribute("aria-label", "KISS · " + message);
      }
      toggle.textContent = i18n(enabled ? "abc_iview_stop" : "abc_iview_start");
      retry.hidden = !["failed", "missing", "unreadable", "service"].includes(
        state
      );
      retry.textContent = i18n("abc_iview_retry");
    },
  };
}

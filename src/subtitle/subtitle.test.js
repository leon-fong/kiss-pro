import { startAbcIview } from "./AbcIviewCaptionProvider";
import { injectJs } from "../injectors";
import { browser } from "../libs/browser";

import { subscribeStorageInvalidation } from "../libs/storageEvents";
import {
  persistYouTubeLayout,
  persistSubtitlePosition,
  runSubtitle,
} from "./subtitle.js";
import { getSettingWithDefault, saveEdit } from "../libs/storage.js";
import { logger } from "../libs/log.js";
import { STOKEY_SETTING } from "../config/storage.js";
import { YouTubeInitializer } from "./YouTubeCaptionProvider.js";

jest.mock("../libs/storageEvents", () => ({
  subscribeStorageInvalidation: jest.fn(),
}));
jest.mock("./AbcIviewCaptionProvider", () => ({ startAbcIview: jest.fn() }));
jest.mock("../libs/browser", () => ({
  browser: {
    storage: {
      onChanged: { addListener: jest.fn(), removeListener: jest.fn() },
    },
  },
}));
jest.mock("../libs/storage.js", () => ({
  saveEdit: jest.fn(),
  getSettingWithDefault: jest.fn(),
}));

jest.mock("../libs/log.js", () =>
  jest.requireActual("../testUtils/scopedLogMock").withScopedLogMock(
    (() => ({
      LogLevel: {
        INFO: { value: "info" },
      },
      logger: {
        warn: jest.fn(),
        error: jest.fn(),
      },
    }))()
  )
);

jest.mock("../injectors/index.js", () => ({
  injectJs: jest.fn(),
  INJECTOR: { subtitle: "subtitle" },
}));

jest.mock("./YouTubeCaptionProvider.js", () => ({
  YouTubeInitializer: jest.fn(),
}));

describe("persistSubtitlePosition", () => {
  let setting;
  beforeEach(() => {
    jest.clearAllMocks();
    setting = {};
    saveEdit.mockImplementation(async (_key, update) => {
      setting = update(setting);
      return { value: setting, changed: true };
    });
  });

  test("layout writes rebase on the latest site preferences", async () => {
    setting = {
      subtitleSetting: {
        positionRatio: 0.2,
        layoutBySite: { future: "custom", abcIview: "split" },
      },
    };
    await persistYouTubeLayout("split");
    expect(setting.subtitleSetting).toEqual({
      positionRatio: 0.2,
      layoutBySite: { future: "custom", abcIview: "split", youtube: "split" },
    });
  });

  test("merges the ratio without replacing unrelated settings", async () => {
    setting = {
      darkMode: "dark",
      subtitleSetting: {
        apiSlug: "microsoft",
        rememberPosition: true,
      },
    };

    await persistSubtitlePosition(0.3);

    expect(setting).toEqual({
      darkMode: "dark",
      subtitleSetting: {
        apiSlug: "microsoft",
        rememberPosition: true,
        positionRatio: 0.3,
      },
    });
    expect(saveEdit).toHaveBeenCalledWith(STOKEY_SETTING, expect.any(Function));
  });

  test("does not break subtitle rendering when storage fails", async () => {
    saveEdit.mockRejectedValueOnce(new Error("storage unavailable"));

    await expect(persistSubtitlePosition(0.3)).resolves.toBeUndefined();
    expect(setting).toEqual({});
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  test("keeps complete subtitle defaults when storage is initially empty", async () => {
    await persistSubtitlePosition(0.3);

    expect(setting).toEqual(
      expect.objectContaining({
        subtitleSetting: expect.objectContaining({
          enabled: true,
          positionRatio: 0.3,
        }),
      })
    );
  });

  test("keeps the merge as a pure intent until storage supplies the latest settings", async () => {
    saveEdit.mockResolvedValueOnce({ changed: true });
    await persistSubtitlePosition(0.4);
    const update = saveEdit.mock.calls[0][1];
    const latest = Object.freeze({
      darkMode: "dark",
      subtitleSetting: Object.freeze({
        rememberPosition: true,
        positionRatio: 0.2,
      }),
    });
    expect(update(latest)).toEqual({
      darkMode: "dark",
      subtitleSetting: { rememberPosition: true, positionRatio: 0.4 },
    });
    expect(latest.subtitleSetting.positionRatio).toBe(0.2);
  });
});

describe("runSubtitle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test.each(["disabled-api", "missing-api"])(
    "does not fall back when the selected service %s is unavailable",
    (selectedSlug) => {
      const disabledApi = {
        apiSlug: "disabled-api",
        apiName: "Disabled API",
        apiType: "Microsoft",
        isDisabled: true,
      };
      const enabledApi = {
        apiSlug: "enabled-api",
        apiName: "Enabled API",
        apiType: "Microsoft",
      };

      runSubtitle({
        href: "https://www.youtube.com/watch?v=video-1",
        setting: {
          subtitleSetting: {
            enabled: true,
            apiSlug: selectedSlug,
          },
          transApis: [disabledApi, enabledApi],
        },
      });

      expect(YouTubeInitializer).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith(
        "start subtitle provider failed",
        expect.any(Error)
      );
    }
  );

  test("watches only changed appearance fields and drops late reads after cleanup", async () => {
    const subtitleSetting = {
      enabled: true,
      apiSlug: "selected",
      isBilingual: true,
      layoutBySite: { youtube: "stacked" },
    };
    await runSubtitle({
      href: "https://www.youtube.com/watch?v=video-1",
      setting: {
        subtitleSetting,
        transApis: [{ apiSlug: "selected", apiType: "Microsoft" }],
      },
    });
    const apply = jest.fn();
    const unsubscribe = jest.fn();
    subscribeStorageInvalidation.mockReturnValue(unsubscribe);
    const stop = YouTubeInitializer.mock.calls[0][0].watchAppearance(apply);
    const refresh = subscribeStorageInvalidation.mock.calls[0][1];
    getSettingWithDefault.mockResolvedValue({
      subtitleSetting: { ...subtitleSetting, positionRatio: 0.3 },
    });
    await refresh();
    expect(apply).not.toHaveBeenCalled();
    getSettingWithDefault.mockResolvedValueOnce({
      subtitleSetting: {
        ...subtitleSetting,
        layoutBySite: { youtube: "split" },
        originStyle: "color: red",
      },
    });
    await refresh();
    expect(apply).toHaveBeenCalledWith({
      layoutBySite: { youtube: "split", abcIview: "split" },
      originStyle: "color: red",
    });
    const pending = refresh();
    stop();
    await pending;
    expect(unsubscribe).toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  test("starts only the selected available service with the aligned runtime slug", () => {
    const selected = { apiSlug: "selected", apiType: "Microsoft" };
    const other = { apiSlug: "other", apiType: "Google" };
    runSubtitle({
      href: "https://www.youtube.com/watch?v=video-1",
      setting: {
        subtitleSetting: { enabled: true, apiSlug: selected.apiSlug },
        transApis: [other, selected],
      },
    });
    expect(YouTubeInitializer).toHaveBeenCalledTimes(1);
    expect(YouTubeInitializer).toHaveBeenCalledWith(
      expect.objectContaining({
        apiSlug: selected.apiSlug,
        apiSetting: selected,
        transApis: [other, selected],
      })
    );
  });
});

describe("ABC iview opt-in", () => {
  const original = process.env.REACT_APP_CLIENT;
  const href = "https://iview.abc.net.au/video/ABC1";
  const setting = {
    subtitleSetting: { enabled: true, abcIviewEnabled: true },
    transApis: [],
  };
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.REACT_APP_CLIENT = "chrome";
  });
  afterEach(() => {
    window.dispatchEvent(new Event("pagehide"));
    if (original === undefined) delete process.env.REACT_APP_CLIENT;
    else process.env.REACT_APP_CLIENT = original;
  });

  test("old preferences, other origins and userscripts cannot start ABC or inject YouTube", async () => {
    await runSubtitle({
      href,
      setting: { subtitleSetting: { enabled: true } },
    });
    await runSubtitle({
      href: "https://iview.abc.net.au.example.com/video/ABC1",
      setting,
    });
    await runSubtitle({ href: href.replace("https:", "http:"), setting });
    await runSubtitle({ href, setting, isUserscript: true });
    expect(startAbcIview).not.toHaveBeenCalled();
    expect(injectJs).not.toHaveBeenCalled();
  });
  test("shows missing service state and stops on live settings changes", async () => {
    const provider = { destroy: jest.fn(), update: jest.fn() };
    startAbcIview.mockReturnValue(provider);
    await runSubtitle({ href, setting });
    expect(startAbcIview).toHaveBeenCalledWith(
      expect.objectContaining({ apiSetting: undefined, autoTranslate: true })
    );
    expect(injectJs).not.toHaveBeenCalled();
    const changed = browser.storage.onChanged.addListener.mock.calls[0][0];
    getSettingWithDefault.mockResolvedValue({
      subtitleSetting: { enabled: false, abcIviewEnabled: true },
    });
    changed({ [STOKEY_SETTING]: {} }, "local");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(provider.destroy).toHaveBeenCalledTimes(1);
  });
});

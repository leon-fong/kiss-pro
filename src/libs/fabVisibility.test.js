import { isFabHiddenOnPage } from "./fabVisibility";

describe("FAB page visibility", () => {
  test.each([false, true])(
    "keeps the global preference %s outside exceptions",
    (isHide) => {
      expect(
        isFabHiddenOnPage(
          { isHide, hideExceptionList: "https://other.example/*" },
          "https://example.com/article"
        )
      ).toBe(isHide);
    }
  );

  test.each([false, true])(
    "inverts the global preference %s for a matching page",
    (isHide) => {
      const config = {
        isHide,
        hideExceptionList: "https://other.example/*,\n https://example.com/*",
      };
      expect(isFabHiddenOnPage(config, "https://example.com/article")).toBe(
        !isHide
      );
      expect(config.isHide).toBe(isHide);
    }
  );

  test("hides by default and still honors exceptions without a saved preference", () => {
    const href = "https://example.com/";
    expect(isFabHiddenOnPage(undefined, href)).toBe(true);
    expect(isFabHiddenOnPage({ size: 64 }, href)).toBe(true);
    expect(isFabHiddenOnPage({ hideExceptionList: "*" }, href)).toBe(false);
  });
});

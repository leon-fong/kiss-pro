import { loadIviewVtt, parseIviewVtt } from "./abcIviewVtt";

const caption = "https://cdn.iview.abc.net.au/cc/dr/ABC1MA1D1_sample.vtt";
const example = `WEBVTT

NOTE generated
00:00:00.000 --> 00:00:01.000

00:00:00.000 --> 00:00:01.000

1
00:00:12.240 --> 00:00:14.500 align:center
First line
Second line

00:14.500 --> 00:16.000
Reply`;

test("keeps multiline English, omits notes and empty markers, rejects segmented or unrelated timelines", () => {
  expect(parseIviewVtt("\uFEFF" + example.replace(/\n/g, "\r\n"), 18)).toEqual([
    { start: 12240, end: 14500, text: "First line\nSecond line" },
    { start: 14500, end: 16000, text: "Reply" },
  ]);
  expect(parseIviewVtt(example, 4)).toEqual([]);
  expect(
    parseIviewVtt(
      example.replace(
        "WEBVTT",
        "WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:900000"
      ),
      18
    )
  ).toEqual([]);
  expect(parseIviewVtt("<html>not VTT</html>", 18)).toEqual([]);
});

const originalFetch = global.fetch;
const originalEntries = performance.getEntriesByType;
const response = (type, text) => ({
  ok: true,
  headers: { get: () => type },
  text: async () => text,
});
const get = () => loadIviewVtt({ duration: 18 }, new AbortController().signal);
beforeEach(() => {
  window.history.replaceState({}, "", "/video/ABC1?unrelated=1");
  global.fetch = jest
    .fn()
    .mockResolvedValue(response("text/vtt; charset=utf-8", example));
  performance.getEntriesByType = jest.fn().mockReturnValue([]);
});
afterEach(() => {
  global.fetch = originalFetch;
  performance.getEntriesByType = originalEntries;
  document.head.querySelector("#abc-test")?.remove();
});

test("prefers actual player request and rejects other episodes, thumbnails, origins and query strings", async () => {
  performance.getEntriesByType.mockReturnValue(
    [
      caption,
      caption.replace("ABC1", "ABC2"),
      caption.replace("/cc/", "/vt/"),
      caption.replace("au/", "au.example/"),
      caption + "?param=1",
    ].map((name) => ({ name }))
  );
  expect(await get()).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    caption,
    expect.objectContaining({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "force-cache",
    })
  );
});

test("after resource eviction reads the current path without a query, only for declared English captions", async () => {
  const track = {
    src: caption,
    srclang: "en",
    kind: "captions",
    type: "text/vtt",
  };
  const data = JSON.stringify({
    tracks: [
      { ...track, srclang: "fr", src: caption.replace("sample", "fr") },
      track,
    ],
  });
  global.fetch.mockResolvedValueOnce(
    response("text/html", JSON.stringify(data))
  );
  expect(await get()).toHaveLength(2);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "/video/ABC1",
    caption,
  ]);
  expect(fetch.mock.calls[0][1].credentials).toBe("omit");
});

test("uses inline track metadata without a page request and rejects non-caption response", async () => {
  const script = document.createElement("script");
  script.id = "abc-test";
  script.type = "application/json";
  script.textContent = JSON.stringify({
    src: caption,
    kind: "captions",
    srclang: "en",
    type: "text/vtt",
  });
  document.head.append(script);
  global.fetch.mockResolvedValueOnce(response("text/html", example));
  expect(await get()).toEqual([]);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([caption]);
});

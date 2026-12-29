// 오프라인용: build.py가 만든 precache.json의 파일을 모두 저장해 두고, 인터넷이 없어도 열리게 합니다.
// VERSION은 build.py가 내용에 맞춰 바꿉니다. 이 줄이 바뀌어야 브라우저가 새 버전을 받습니다.
const VERSION = "ab6f401f7757";
const PREFIX = "engwiki-", CACHE = PREFIX + VERSION;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const list = await (await fetch("precache.json", { cache: "no-store" })).json();
    const cache = await caches.open(CACHE);
    await cache.addAll(list.files.map((f) => new Request(f, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const hit = await caches.match(req.url, { ignoreSearch: true });
    // Safari는 녹음을 Range 요청으로 받으므로, 요청한 구간만 206으로 돌려줍니다.
    const range = req.headers.get("range");
    if (hit && range) return partial(hit, range);
    if (hit) return hit;
    try { return await fetch(req); }
    catch { return (await caches.match("./")) || Response.error(); }
  })());
});

async function partial(res, range) {
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? +m[1] : 0, end = m && m[2] ? +m[2] : size - 1;
  if (m && !m[1] && m[2]) { start = Math.max(size - +m[2], 0); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    "Content-Type": res.headers.get("Content-Type") || "audio/mpeg", "Content-Range": `bytes ${start}-${end}/${size}`,
    "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes" } });
}

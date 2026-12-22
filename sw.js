"use strict";

// Satisfactory計算機 PWA service worker
// 方針: ナビゲーションは network-first（オンライン時は常に最新を表示）、
// それ以外は cache-first。プリキャッシュはオフライン起動用の保険のみ。
var CACHE_NAME = "satcalc-precache-v2";
var PRECACHE_URLS = ["./index.html", "./icon-180.png", "./manifest.webmanifest"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return Promise.all(
          PRECACHE_URLS.map(function (url) {
            return fetch(url, { cache: "no-cache" }).then(function (res) {
              return cache.put(url, res);
            });
          })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_NAME;
            })
            .map(function (key) {
              return caches.delete(key);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") {
    return;
  }

  // ページ遷移は network-first。失敗した時だけキャッシュの index.html を返す。
  if (request.mode === "navigate") {
    // cache: "no-cache" で毎回サーバーへ再検証する。GitHub Pages の
    // max-age=600 のHTTPキャッシュに旧HTMLが残っていても、公開直後の
    // 起動で旧版を表示し続けないため。
    event.respondWith(
      fetch(request, { cache: "no-cache" }).catch(function () {
        return caches.match("./index.html");
      })
    );
    return;
  }

  // それ以外は cache-first → network。
  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) {
        return cached;
      }
      return fetch(request);
    })
  );
});

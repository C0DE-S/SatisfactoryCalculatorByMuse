"use strict";

// Satisfactory計算機 PWA service worker
// 方針: ナビゲーションは network-first（オンライン時は常に最新を表示。
// サーバー障害時は保存済みの版）、
// それ以外は cache-first。オフライン起動用の index.html は、オンラインで
// 開くたびに取得した最新版で上書きする（インストール時の版に固定しない）。
var CACHE_NAME = "satcalc-precache-v2";
var PRECACHE_URLS = ["./index.html", "./icon-180.png", "./manifest.webmanifest"];

// アプリ本体（スコープ直下または index.html）への遷移かどうか
function isAppPage(request) {
  var path = new URL(request.url).pathname;
  return (
    path === new URL("./", self.location.href).pathname ||
    path === new URL("./index.html", self.location.href).pathname
  );
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return Promise.all(
          PRECACHE_URLS.map(function (url) {
            return fetch(url, { cache: "no-cache" }).then(function (res) {
              if (!res.ok) {
                throw new Error("precache " + res.status);
              }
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
    var network = fetch(request, { cache: "no-cache" });
    event.respondWith(
      network.then(
        function (res) {
          // サーバー側の障害中も、保存済みの版があればそれを表示する。
          if (res.status < 500 || !isAppPage(request)) {
            return res;
          }
          return caches.match("./index.html").then(function (cached) {
            return cached || res;
          });
        },
        function () {
          return caches.match("./index.html");
        }
      )
    );
    // 正常に取得できた最新版だけを保存する。通信失敗・エラー応答・
    // 保存失敗のときは、前のオフライン用コピーをそのまま残す。
    if (isAppPage(request)) {
      var copied = network.then(function (res) {
        return res.ok && !res.redirected ? res.clone() : null;
      });
      event.waitUntil(
        copied
          .then(function (copy) {
            if (!copy) {
              return;
            }
            return caches.open(CACHE_NAME).then(function (cache) {
              return cache.put("./index.html", copy);
            });
          })
          .catch(function () {})
      );
    }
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

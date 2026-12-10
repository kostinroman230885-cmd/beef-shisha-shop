/* Отправка заявки из магазина боту без сервера: шифрование в браузере + почтовый ящик ntfy.sh.
   Читать заявку может только бот (приватный ключ на его компьютере). Подробности: bot/relay.py. */
(function (root) {
  "use strict";
  function b64u(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function subtle() {
    var c = root.crypto;
    if (!c || !c.subtle || !c.getRandomValues) throw new Error("no webcrypto");
    return c;
  }
  function rand(n) {
    var a = "abcdefghijklmnopqrstuvwxyz0123456789", b = new Uint8Array(n), s = "";
    subtle().getRandomValues(b);
    for (var i = 0; i < n; i++) s += a.charAt(b[i] % a.length);
    return s;
  }
  // Конверт: base64url(RSA-OAEP(ключ AES)) . base64url(iv) . base64url(AES-GCM(текст))
  function encrypt(pubSpkiB64, text) {
    var c = subtle(), s = c.subtle;
    return s.importKey("spki", unb64(pubSpkiB64), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]).then(function (pub) {
      return s.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]).then(function (aes) {
        var iv = c.getRandomValues(new Uint8Array(12));
        return s.encrypt({ name: "AES-GCM", iv: iv }, aes, new TextEncoder().encode(text)).then(function (ct) {
          return s.exportKey("raw", aes).then(function (raw) {
            return s.encrypt({ name: "RSA-OAEP" }, pub, raw).then(function (wrapped) {
              return b64u(wrapped) + "." + b64u(iv) + "." + b64u(ct);
            });
          });
        });
      });
    });
  }
  function chunks(envelope, size) {
    var id = rand(12), n = Math.max(1, Math.ceil(envelope.length / size)), out = [];
    for (var i = 0; i < n; i++) out.push(JSON.stringify({ m: id, s: i, n: n, d: envelope.slice(i * size, (i + 1) * size) }));
    return out;
  }
  function post(url, body, ms) {
    var ctl = root.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 12000);
    return fetch(url, { method: "POST", body: body, headers: { "Content-Type": "text/plain; charset=utf-8" }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error("http " + r.status); return r; }, function (e) { clearTimeout(timer); throw e; });
  }
  // Публикует зашифрованную заявку; промис завершается, когда все куски приняты ящиком.
  function publish(cfg, plaintext) {
    return encrypt(cfg.pub, plaintext).then(function (envelope) {
      var parts = chunks(envelope, 3000);
      return parts.reduce(function (p, body) { return p.then(function () { return post(cfg.server + "/" + cfg.topic, body); }); }, Promise.resolve());
    });
  }
  // Ждёт ответ бота («принято», номер BS-…) в одноразовой теме. Резолвит ответ или null по таймауту.
  function waitAck(cfg, nonce, ms) {
    var until = Date.now() + ms, url = cfg.server + "/bsack-" + nonce + "/json?poll=1&since=all";
    function tick() {
      return fetch(url).then(function (r) { return r.ok ? r.text() : ""; }, function () { return ""; }).then(function (text) {
        var lines = String(text).split("\n");
        for (var i = 0; i < lines.length; i++) {
          if (!lines[i].trim()) continue;
          try {
            var ev = JSON.parse(lines[i]);
            if (ev.event === "message") return JSON.parse(ev.message);
          } catch (e) {}
        }
        if (Date.now() >= until) return null;
        return new Promise(function (res) { setTimeout(res, 1500); }).then(tick);
      });
    }
    return tick();
  }
  root.BSRelay = { encrypt: encrypt, chunks: chunks, publish: publish, waitAck: waitAck, rand: rand };
})(typeof window !== "undefined" ? window : globalThis);

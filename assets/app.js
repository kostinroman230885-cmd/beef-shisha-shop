(function () {
  "use strict";
  var tg = window.Telegram && window.Telegram.WebApp;
  var inTg = !!(tg && tg.initData);
  var view = document.getElementById("view");
  var LEVELS = { light: ["Лёгкая", "#2ea043"], medium: ["Средняя", "#d29922"], strong: ["Крепкая", "#e0532f"] };
  var PAGE = 24;
  var S = {
    data: null, flavors: [], byFlavor: {}, byVariant: {}, brands: {}, lines: {},
    cart: load("bs_cart", {}), fav: load("bs_fav", []), age: load("bs_age", false),
    shown: PAGE, me: null, stack: []
  };
  var BOT = "beefshisha_bot";
  var mainHandler = null;
  var PAYMENTS = { cash: "Наличными при получении", transfer: "Переводом", ask: "Уточнить у менеджера" };
  var METHODS = { delivery: "Доставка курьером", pickup: "Самовывоз" };
  S.orders = load("bs_orders", []);

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function norm(s) { return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}\s/-]+/gu, " ").replace(/\s+/g, " ").trim(); }
  function splitName(n) { var i = n.indexOf(" / "); return i > 0 ? [n.slice(0, i), n.slice(i + 3)] : [n, ""]; }
  function haptic(kind) { try { if (!tg || !tg.HapticFeedback) return; if (kind === "ok" || kind === "error") tg.HapticFeedback.notificationOccurred(kind === "ok" ? "success" : "error"); else tg.HapticFeedback.impactOccurred(kind || "light"); } catch (e) {} }
  function toast(t) { var el = document.getElementById("toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 1600); }
  function host(u) { try { return new URL(u).host.replace(/^www\./, ""); } catch (e) { return u; } }
  function openLink(u) { if (tg && tg.openLink) tg.openLink(u); else window.open(u, "_blank"); }

  // ---------- Данные ----------
  function index(data) {
    S.data = data; S.order = []; S.idx = {};
    data.brands.forEach(function (b) {
      S.brands[b.id] = b;
      b.count = 0;
      b.lines.forEach(function (l) {
        S.lines[l.id] = l; l.brand = b;
        l.flavors.forEach(function (f) {
          f.brand = b; f.line = l; b.count++;
          var nm = splitName(f.name); f.ru = nm[0]; f.en = nm[1];
          f.hay = norm(b.name + " " + l.name + " " + f.name);
          f.sizes = f.variants.map(function (v) { return v.size; }).filter(Boolean);
          f.cover = null;
          f.variants.forEach(function (v) { v.flavor = f; S.byVariant[v.id] = v; S.idx[v.id] = S.order.length; S.order.push(v); if (!f.cover && v.img) f.cover = v.img; });
          S.byFlavor[f.id] = f; S.flavors.push(f);
        });
      });
    });
  }
  function grams(size) { var m = /^(\d+)\s*г$/.exec(size || ""); return m ? +m[1] : null; }
  function lineLabel(f) { return f.brand.lines.length > 1 ? f.brand.name + " · " + f.line.name : f.brand.name; }
  function cartCount() { var n = 0; for (var k in S.cart) n += S.cart[k]; return n; }
  function inCart(f) { return f.variants.some(function (v) { return S.cart[v.id]; }); }
  function isFav(f) { return S.fav.indexOf(f.id) !== -1; }
  function saveCart() { save("bs_cart", S.cart); badges(); if (typeof pushCloud === "function") pushCloud(); }
  function badges() {
    document.getElementById("cartCount").textContent = cartCount() || "";
    document.getElementById("favCount").textContent = S.fav.length || "";
  }
  function priceLabel(v) { return v && v.price != null ? Number(v.price).toLocaleString("ru-RU") + " ₫" : "Цена по запросу"; }

  // ---------- Главная кнопка Telegram ----------
  function setMain(text, fn) {
    mainHandler = fn;
    if (inTg) {
      tg.MainButton.setParams({ text: text, is_visible: true, is_active: true, color: "#e0532f", text_color: "#ffffff" });
    } else {
      var el = document.getElementById("mainbtn"); el.textContent = text; el.hidden = false;
    }
  }
  function hideMain() {
    mainHandler = null;
    if (inTg) tg.MainButton.hide(); else document.getElementById("mainbtn").hidden = true;
  }
  function mainProgress(on) { if (inTg) { if (on) tg.MainButton.showProgress(false); else tg.MainButton.hideProgress(); } }
  function onMain() { if (mainHandler) mainHandler(); }
  function cartMain() {
    var n = cartCount();
    if (n) setMain("Корзина · " + n + " шт.", function () { go("#/cart"); }); else hideMain();
  }

  // ---------- Маршруты ----------
  function route() {
    var h = location.hash.slice(1) || "/";
    var i = h.indexOf("?");
    var path = i === -1 ? h : h.slice(0, i);
    return { parts: path.split("/").filter(Boolean), q: new URLSearchParams(i === -1 ? "" : h.slice(i + 1)) };
  }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function back() { if (S.stack.length > 1) history.back(); else go("#/"); }

  function render() {
    if (!S.age) { ageScreen(); return; }
    if (S.pendingCart) { var pc = S.pendingCart; S.pendingCart = null; applyShared(pc); return; }
    var h = location.hash || "#/";
    if (S.stack.length > 1 && S.stack[S.stack.length - 2] === h) S.stack.pop();
    else if (S.stack[S.stack.length - 1] !== h) S.stack.push(h);
    var r = route();
    var p = r.parts;
    if (inTg) { if (p.length) tg.BackButton.show(); else tg.BackButton.hide(); }
    document.getElementById("sheet").hidden = true;
    tabs(p, r.q);
    if (!p.length) home();
    else if (p[0] === "catalog") listing(r.q);
    else if (p[0] === "brand") listing(new URLSearchParams("brand=" + p[1]));
    else if (p[0] === "line") listing(new URLSearchParams("line=" + p[1]));
    else if (p[0] === "p") product(p[1], +(r.q.get("v") || 0));
    else if (p[0] === "fav") listing(new URLSearchParams("fav=1"));
    else if (p[0] === "cart") cart();
    else if (p[0] === "checkout") checkout();
    else if (p[0] === "done") done(decodeURIComponent(p[1] || ""));
    else if (p[0] === "orders") ordersPage();
    else if (p[0] === "info") infoPage();
    else home();
    window.scrollTo(0, 0);
  }

  function tabs(p, q) {
    var cur = p[0] === "brand" ? p[1] : (p[0] === "line" && S.lines[p[1]] ? S.lines[p[1]].brand.id : (p[0] === "catalog" ? (q.get("brand") || "all") : ""));
    var html = '<a class="tab' + (!p.length ? " on" : "") + '" href="#/">Главная</a>' +
      '<a class="tab' + (cur === "all" ? " on" : "") + '" href="#/catalog">Весь каталог</a>';
    S.data.brands.forEach(function (b) { html += '<a class="tab' + (cur === b.id ? " on" : "") + '" href="#/brand/' + b.id + '">' + esc(b.name) + "</a>"; });
    html += '<a class="tab' + (p[0] === "orders" ? " on" : "") + '" href="#/orders">Мои заказы</a>' +
      '<a class="tab' + (p[0] === "info" ? " on" : "") + '" href="#/info">Контакты</a>';
    document.getElementById("tabs").innerHTML = html;
  }

  function crumbs(items) {
    return '<div class="crumbs">' + items.map(function (it, i) {
      var last = i === items.length - 1;
      return (last || !it[1] ? "<span>" + esc(it[0]) + "</span>" : '<a href="' + it[1] + '">' + esc(it[0]) + "</a>") + (last ? "" : "<span>›</span>");
    }).join("") + "</div>";
  }

  function placeholder(f, big) {
    var initials = f.brand.name.replace(/[^A-Za-zА-Яа-я]/g, "").slice(0, 2).toUpperCase();
    return '<div class="ph"><b>' + esc(initials) + "</b>" + (big ? "Фото от производителя пока нет" : "нет фото") + "</div>";
  }
  function imgTag(img, f, size, big) {
    if (!img) return placeholder(f, big);
    return '<img loading="lazy" decoding="async" src="' + img[size] + '" alt="' + esc(f.ru) + '">';
  }

  function card(f) {
    var lv = LEVELS[f.level];
    var sizes = f.sizes.length ? f.sizes.join(" · ") : "";
    var one = f.variants.length === 1;
    var added = inCart(f);
    return '<div class="card">' +
      '<a href="#/p/' + f.id + '">' + imgTag(f.cover, f, "s") + "</a>" +
      (lv ? '<span class="badge" style="background:' + lv[1] + '">' + lv[0] + "</span>" : "") +
      '<button class="fav" data-fav="' + f.id + '">' + (isFav(f) ? "♥" : "♡") + "</button>" +
      '<a class="body" href="#/p/' + f.id + '"><span class="name">' + esc(f.ru) + "</span>" +
      '<span class="meta">' + esc(lineLabel(f)) + "</span>" +
      (sizes ? '<span class="meta">' + esc(sizes) + "</span>" : "") +
      '<span class="price">' + priceLabel(f.variants[0]) + "</span></a>" +
      '<div style="padding:0 10px 10px">' +
      (one ? '<button class="add' + (added ? " in" : "") + '" style="width:100%" data-add="' + f.variants[0].id + '">' + (added ? "✓ В корзине" : "В корзину") + "</button>"
           : '<a class="add' + (added ? " in" : "") + '" style="display:block;text-align:center" href="#/p/' + f.id + '">' + (added ? "✓ В корзине" : "Выбрать фасовку") + "</a>") +
      "</div></div>";
  }

  // ---------- Главная ----------
  function home() {
    var html = '<section class="hero"><h1>Табак и кальяны с доставкой</h1>' +
      "<p>" + esc(S.data.shop.city) + ". Соберите корзину, менеджер подтвердит сумму и время доставки.</p>" +
      '<a class="btn" href="#/catalog">Смотреть каталог</a></section>';
    html += "<h2>Бренды</h2><div class=\"grid\">";
    S.data.brands.forEach(function (b) {
      var cover = null;
      b.lines.some(function (l) { return l.flavors.some(function (f) { if (f.cover) { cover = f.cover; return true; } return false; }); });
      html += '<a class="brand" href="#/brand/' + b.id + '">' +
        (cover ? '<div class="bimg" style="background-image:url(' + cover.s + ')"></div>' : '<div class="bimg ph"><b>' + esc(b.name.slice(0, 2).toUpperCase()) + "</b></div>") +
        "<b>" + esc(b.name) + "</b><span>" + b.count + " позиций · " + b.lines.length + (b.lines.length === 1 ? " линейка" : " линеек") + "</span></a>";
    });
    html += "</div><h2>Подбор по крепости</h2><div class=\"chips\">";
    Object.keys(LEVELS).forEach(function (k) {
      var n = S.flavors.filter(function (f) { return f.level === k; }).length;
      html += '<a class="chip" href="#/catalog?level=' + k + '"><span style="color:' + LEVELS[k][1] + '">●</span> ' + LEVELS[k][0] + " · " + n + "</a>";
    });
    html += "</div>";
    var fav = S.flavors.filter(isFav);
    if (fav.length) {
      html += "<h2>Избранное</h2><div class=\"hscroll\">" + fav.slice(0, 10).map(card).join("") + "</div>";
    }
    html += '<h2>Покупателю</h2><div class="grid">' +
      '<a class="brand" href="#/orders"><div class="bimg ph"><b>📦</b></div><b>Мои заказы</b><span>' + S.orders.length + " в истории</span></a>" +
      '<a class="brand" href="#/info"><div class="bimg ph"><b>🧭</b></div><b>Контакты</b><span>Доставка, оплата, канал</span></a></div>';
    html += '<p class="note">Фото и описания взяты с официальных сайтов производителей. Табачная продукция только для лиц старше 18 лет.</p>';
    view.innerHTML = html;
    cartMain();
  }

  // ---------- Каталог с фильтрами ----------
  function listing(q) {
    var brand = S.brands[q.get("brand") || ""] || null;
    var line = S.lines[q.get("line") || ""] || null;
    if (line) brand = line.brand;
    var size = q.get("size") || "";
    var level = q.get("level") || "";
    var sort = q.get("sort") || "";
    var text = q.get("q") || "";
    var favOnly = q.get("fav") === "1";
    var list = S.flavors.filter(function (f) {
      if (brand && f.brand !== brand) return false;
      if (line && f.line !== line) return false;
      if (level && f.level !== level) return false;
      if (size && f.sizes.indexOf(size) === -1) return false;
      if (favOnly && !isFav(f)) return false;
      return true;
    });
    if (text) {
      var words = norm(text).split(" ").filter(Boolean);
      list = list.filter(function (f) { return words.every(function (w) { return f.hay.indexOf(w) !== -1; }); });
    }
    if (sort === "az") list = list.slice().sort(function (a, b) { return a.ru.localeCompare(b.ru, "ru"); });
    if (sort === "photo") list = list.slice().sort(function (a, b) { return (b.cover ? 1 : 0) - (a.cover ? 1 : 0); });
    var title = favOnly ? "Избранное" : text ? "Поиск: «" + text + "»" : line ? line.name : brand ? brand.name : level ? LEVELS[level][0] + " крепость" : "Весь каталог";
    var cr = [["Главная", "#/"]];
    if (brand) cr.push([brand.name, "#/brand/" + brand.id]);
    if (line && brand.lines.length > 1) cr.push([line.name, ""]);
    if (!brand) cr.push([title, ""]);
    var html = crumbs(cr) + "<h1>" + esc(title) + "</h1>";
    if (line && line.strength) html += '<div class="sub">Крепость линейки: ' + esc(line.strength) + "</div>";
    if (brand && brand.lines.length > 1) {
      html += '<div class="chips" style="margin:8px 0">' +
        '<a class="chip' + (!line ? " on" : "") + '" href="#/brand/' + brand.id + '">Все линейки</a>' +
        brand.lines.map(function (l) { return '<a class="chip' + (line === l ? " on" : "") + '" href="#/line/' + l.id + '">' + esc(l.name) + " · " + l.flavors.length + "</a>"; }).join("") + "</div>";
    }
    var active = (size ? 1 : 0) + (level ? 1 : 0) + (sort ? 1 : 0);
    html += '<div class="toolbar"><button class="chip" id="filters">⚙︎ Фильтры' + (active ? " · " + active : "") + "</button>" +
      '<span class="count">' + list.length + " " + plural(list.length) + "</span></div>";
    if (!list.length) {
      html += '<div class="empty">' + (favOnly ? "В избранном пока пусто. Нажмите ♡ на карточке вкуса." : "Ничего не нашлось. Попробуйте другой запрос или сбросьте фильтры.") + "</div>";
    } else {
      html += '<div class="grid">' + list.slice(0, S.shown).map(card).join("") + "</div>";
      if (list.length > S.shown) html += '<button class="more" id="more">Показать ещё ' + Math.min(PAGE, list.length - S.shown) + "</button>";
    }
    view.innerHTML = html;
    var moreBtn = document.getElementById("more");
    if (moreBtn) moreBtn.onclick = function () { S.shown += PAGE; var y = window.scrollY; listing(q); window.scrollTo(0, y); };
    document.getElementById("filters").onclick = function () { filterSheet(q, brand, line); };
    cartMain();
  }
  function plural(n) { var t = n % 100, l = n % 10; if (t > 10 && t < 15) return "позиций"; if (l === 1) return "позиция"; if (l > 1 && l < 5) return "позиции"; return "позиций"; }

  function filterSheet(q, brand, line) {
    var sheet = document.getElementById("sheet");
    var pool = S.flavors.filter(function (f) { return (!brand || f.brand === brand) && (!line || f.line === line); });
    var sizes = [];
    pool.forEach(function (f) { f.sizes.forEach(function (s) { if (grams(s) && sizes.indexOf(s) === -1) sizes.push(s); }); });
    sizes.sort(function (a, b) { return grams(a) - grams(b); });
    var cur = { size: q.get("size") || "", level: q.get("level") || "", sort: q.get("sort") || "" };
    function chip(group, value, label) { return '<button class="chip' + (cur[group] === value ? " on" : "") + '" data-g="' + group + '" data-v="' + value + '">' + label + "</button>"; }
    function draw() {
      var html = '<div class="panel"><h3>Фильтры</h3>';
      if (sizes.length) html += '<div class="group"><p>Граммовка</p><div class="chips">' + chip("size", "", "Любая") + sizes.map(function (s) { return chip("size", s, esc(s)); }).join("") + "</div></div>";
      html += '<div class="group"><p>Крепость</p><div class="chips">' + chip("level", "", "Любая") + Object.keys(LEVELS).map(function (k) { return chip("level", k, LEVELS[k][0]); }).join("") + "</div></div>";
      html += '<div class="group"><p>Сортировка</p><div class="chips">' + chip("sort", "", "Как у производителя") + chip("sort", "az", "По алфавиту") + chip("sort", "photo", "Сначала с фото") + "</div></div>";
      html += '<button class="btn" id="apply" style="width:100%">Показать</button></div>';
      sheet.innerHTML = html;
    }
    draw();
    sheet.hidden = false;
    sheet.onclick = function (e) {
      if (e.target === sheet) { sheet.hidden = true; return; }
      var c = e.target.closest("[data-g]");
      if (c) { cur[c.dataset.g] = c.dataset.v; haptic("light"); draw(); return; }
      if (e.target.id === "apply") {
        var params = new URLSearchParams(q.toString());
        ["size", "level", "sort"].forEach(function (k) { if (cur[k]) params.set(k, cur[k]); else params.delete(k); });
        if (line) { params.set("line", line.id); params.delete("brand"); } else if (brand) params.set("brand", brand.id);
        S.shown = PAGE;
        sheet.hidden = true;
        go("#/catalog?" + params.toString());
      }
    };
  }

  // ---------- Карточка товара ----------
  function product(id, vi) {
    var f = S.byFlavor[id];
    if (!f) { view.innerHTML = '<div class="empty">Товар не найден.</div>'; hideMain(); return; }
    vi = Math.min(Math.max(vi || 0, 0), f.variants.length - 1);
    var v = f.variants[vi];
    var img = v.img || f.cover;
    var lv = LEVELS[f.level];
    var qty = product.qty && product.qty.id === v.id ? product.qty.n : 1;
    var cr = [["Главная", "#/"], [f.brand.name, "#/brand/" + f.brand.id]];
    if (f.brand.lines.length > 1) cr.push([f.line.name, "#/line/" + f.line.id]);
    cr.push([f.ru, ""]);
    var word = f.sizes.every(function (s) { return grams(s); }) ? "Фасовка" : "Вариант";
    var html = '<div class="product">' + crumbs(cr) +
      '<div class="pimg">' + imgTag(img, f, "l", true) +
      (lv ? '<span class="badge" style="background:' + lv[1] + '">' + lv[0] + "</span>" : "") +
      '<button class="fav" data-fav="' + f.id + '">' + (isFav(f) ? "♥" : "♡") + "</button></div>" +
      "<h1>" + esc(f.ru) + "</h1>" + (f.en ? '<div class="en">' + esc(f.en) + "</div>" : "") +
      '<div class="box">';
    if (f.variants.length > 1) {
      html += '<div class="sub" style="margin:0 0 6px">' + word + '</div><div class="chips">' + f.variants.map(function (x, i) {
        return '<a class="chip' + (i === vi ? " on" : "") + '" href="#/p/' + f.id + "?v=" + i + '">' + esc(x.size || "—") + (S.cart[x.id] ? " ✓" : "") + "</a>";
      }).join("") + "</div><div style=\"height:12px\"></div>";
    }
    html += '<div class="price-big">' + priceLabel(v) + "</div>" +
      '<div class="stock">' + (v.inStock ? "В наличии" : "Нет в наличии") + "</div>" +
      (v.inStock ? '<div style="display:flex;align-items:center;gap:12px;margin-top:10px"><div class="stepper"><button data-q="-1">−</button><span id="qty">' + qty + '</span><button data-q="1">+</button></div>' +
        (S.cart[v.id] ? '<span class="sub" style="margin:0">В корзине: ' + S.cart[v.id] + "</span>" : "") + "</div>" : "") +
      "</div>";
    html += '<div class="box"><div class="row"><span>Бренд</span><span>' + esc(f.brand.name) + "</span></div>" +
      '<div class="row"><span>Линейка</span><span>' + esc(f.line.name) + "</span></div>" +
      (f.strength ? '<div class="row"><span>Крепость</span><span>' + esc(f.strength) + "</span></div>" : "") +
      (v.size ? '<div class="row"><span>' + word + "</span><span>" + esc(v.size) + "</span></div>" : "") + "</div>";
    if (f.desc) {
      html += '<div class="box"><div class="desc">' + esc(f.desc) + "</div>" +
        (f.descSource ? '<div class="src">Фото и описание: <a href="#" data-link="' + esc(f.descSource) + '">' + esc(host(f.descSource)) + "</a></div>" : "") + "</div>";
    } else {
      html += '<div class="box note" style="margin-top:10px">У производителя нет описания этой позиции на официальном сайте. Подробности подскажет менеджер.</div>';
    }
    var related = f.line.flavors.filter(function (x) { return x !== f; }).slice(0, 10);
    if (related.length) html += "<h2>Ещё из линейки</h2><div class=\"hscroll\">" + related.map(card).join("") + "</div>";
    html += "</div>";
    view.innerHTML = html;
    function addNow() {
      var n = +document.getElementById("qty").textContent || 1;
      S.cart[v.id] = Math.min(99, (S.cart[v.id] || 0) + n);
      saveCart(); haptic("ok"); toast("Добавлено в корзину: " + n + " шт.");
      product.qty = null;
      product(f.id, vi);
    }
    if (v.inStock) {
      view.querySelectorAll("[data-q]").forEach(function (b) {
        b.onclick = function () {
          var n = Math.min(99, Math.max(1, (+document.getElementById("qty").textContent || 1) + (+b.dataset.q)));
          document.getElementById("qty").textContent = n; product.qty = { id: v.id, n: n }; haptic("light");
          setMain("Добавить в корзину · " + n + " шт.", addNow);
        };
      });
      setMain("Добавить в корзину · " + qty + " шт.", addNow);
    } else hideMain();
  }

  // ---------- Корзина ----------
  function cartLines() {
    return Object.keys(S.cart).map(function (id) { return { v: S.byVariant[id], id: id, n: S.cart[id] }; });
  }
  function cart() {
    var lines = cartLines();
    var html = crumbs([["Главная", "#/"], ["Корзина", ""]]) + "<h1>Корзина</h1>";
    if (!lines.length) {
      view.innerHTML = html + '<div class="empty">Корзина пуста.<br><br><a class="btn" href="#/catalog">В каталог</a></div>';
      hideMain(); return;
    }
    var bad = 0;
    lines.forEach(function (l) {
      if (!l.v) { bad++; html += '<div class="citem"><div class="info"><b>Позиция больше не продаётся</b></div><button class="del" data-del="' + esc(l.id) + '">✕</button></div>'; return; }
      var f = l.v.flavor;
      html += '<div class="citem">' + (l.v.img || f.cover ? '<img class="thumb" loading="lazy" src="' + (l.v.img || f.cover).s + '" alt="">' : placeholder(f)) +
        '<a class="info" href="#/p/' + f.id + "?v=" + f.variants.indexOf(l.v) + '"><b>' + esc(f.ru) + "</b><span>" + esc(lineLabel(f)) + (l.v.size ? " · " + esc(l.v.size) : "") + "</span><br><span>" + priceLabel(l.v) + "</span></a>" +
        '<div class="stepper"><button data-dec="' + l.id + '">−</button><span>' + l.n + '</span><button data-inc="' + l.id + '">+</button></div></div>';
    });
    var count = cartCount();
    html += '<div class="box"><div class="sum"><span>Товаров</span><span>' + count + " шт.</span></div>" +
      '<div class="sum"><span>Итого</span><span>подтвердит менеджер</span></div>' +
      '<div class="note">Цены сейчас по запросу: менеджер назовёт сумму и способ оплаты при подтверждении. Оплата в приложении не списывается.</div></div>' +
      '<button class="more share" id="share">🔗 Поделиться корзиной</button>' +
      '<button class="more" id="clear">Очистить корзину</button>';
    view.innerHTML = html;
    document.getElementById("clear").onclick = function () { S.cart = {}; saveCart(); haptic("medium"); cart(); };
    document.getElementById("share").onclick = shareSheet;
    if (bad) hideMain();
    else if (!inTg) setMain("Оформить в Telegram · " + count + " шт.", function () { openLink(botLink(cartCode())); });
    else setMain("Оформить заявку · " + count + " шт.", function () { go("#/checkout"); });
  }

  // ---------- Оформление ----------
  function checkout() {
    var lines = cartLines().filter(function (l) { return l.v; });
    if (!lines.length) { go("#/cart"); return; }
    var draft = load("bs_form", {});
    var method = draft.method === "pickup" ? "pickup" : "delivery";
    var pay = PAYMENTS[draft.payment] ? draft.payment : "ask";
    function radio(name, value, label, cur) { return '<label class="opt"><input type="radio" name="' + name + '" value="' + value + '"' + (cur === value ? " checked" : "") + "><span>" + label + "</span></label>"; }
    var html = crumbs([["Корзина", "#/cart"], ["Оформление", ""]]) + "<h1>Оформление заявки</h1>" +
      '<div class="sub">' + cartCount() + " шт. · " + esc(S.data.shop.city) + "</div>" +
      '<form id="form" novalidate>' +
      '<label class="f" for="fname">Имя</label><input class="input" id="fname" name="name" maxlength="60" autocomplete="name" value="' + esc(draft.name || "") + '">' +
      '<label class="f" for="fphone">Телефон</label><input class="input" id="fphone" name="phone" maxlength="30" type="tel" autocomplete="tel" placeholder="+84 …" value="' + esc(draft.phone || "") + '">' +
      '<p class="f">Получение</p><div class="opts">' + radio("method", "delivery", "Доставка курьером", method) + radio("method", "pickup", "Самовывоз", method) + "</div>" +
      '<label class="f" for="faddr" id="laddr">' + (method === "pickup" ? "Примечание к самовывозу" : "Адрес доставки") + '</label><textarea class="input" id="faddr" name="address" maxlength="300" placeholder="' + (method === "pickup" ? "Необязательно" : "Улица, дом, отель или ориентир") + '">' + esc(draft.address || "") + "</textarea>" +
      '<label class="f" for="fwhen">Когда</label><input class="input" id="fwhen" name="when" maxlength="60" placeholder="Как можно скорее" value="' + esc(draft.when || "") + '">' +
      '<p class="f">Оплата</p><div class="opts">' + Object.keys(PAYMENTS).map(function (k) { return radio("payment", k, PAYMENTS[k], pay); }).join("") + "</div>" +
      '<label class="f" for="fcomment">Комментарий</label><textarea class="input" id="fcomment" name="comment" maxlength="300" placeholder="Необязательно">' + esc(draft.comment || "") + "</textarea>" +
      '<label class="check"><input type="checkbox" id="fage"' + (S.age ? " checked" : "") + "><span>Мне есть 18 лет. Табачная продукция продаётся только совершеннолетним.</span></label>" +
      "" + '<div class="err" id="err" hidden></div>' +
      '<div class="note">Оплата в приложении не списывается. Менеджер подтвердит сумму, время и способ оплаты.</div></form>';
    view.innerHTML = html;
    var form = document.getElementById("form");
    function val(name) { var el = form.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ""; }
    form.oninput = form.onchange = function () {
      var m = val("method");
      document.getElementById("laddr").textContent = m === "pickup" ? "Примечание к самовывозу" : "Адрес доставки";
      form.address.placeholder = m === "pickup" ? "Необязательно" : "Улица, дом, отель или ориентир";
      save("bs_form", { name: form.name.value, phone: form.phone.value, address: form.address.value, when: form.when.value, comment: form.comment.value, method: m, payment: val("payment") });
    };
    setMain("Отправить заявку", submit);
  }
  function fail(text, withChat) {
    var e = document.getElementById("err");
    if (e) {
      e.textContent = text;
      if (withChat && inTg) { var b = document.createElement("button"); b.type = "button"; b.className = "more"; b.setAttribute("data-tg", "https://t.me/" + BOT + "?start=shop"); b.textContent = "Открыть чат с ботом"; e.appendChild(b); }
      e.hidden = false;
    }
    haptic("error"); mainProgress(false); submit.busy = false;
  }
  function bytes(s) { try { return new TextEncoder().encode(s).length; } catch (e) { return s.length * 2; }
  }
  function cut(s, n) { return String(s || "").trim().slice(0, n); }
  function newRef() { var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = ""; for (var i = 0; i < 6; i++) s += a.charAt(Math.floor(Math.random() * a.length)); return s; }
  function submit() {
    var form = document.getElementById("form");
    if (!form || submit.busy) return;
    var age = document.getElementById("fage").checked;
    var method = (form.querySelector('input[name="method"]:checked') || {}).value || "delivery";
    var pay = (form.querySelector('input[name="payment"]:checked') || {}).value || "ask";
    if (!form.name.value.trim()) return fail("Укажите имя.");
    if (!form.phone.value.trim()) return fail("Укажите телефон.");
    if (method === "delivery" && form.address.value.trim().length < 4) return fail("Укажите адрес доставки.");
    if (!age) return fail("Подтвердите, что вам есть 18 лет.");
    var items = cartLines().filter(function (l) { return l.v; }).map(function (l) { return [l.id, Math.min(99, l.n)]; });
    if (items.length > 50) return fail("В одной заявке не больше 50 позиций. Уберите лишнее и отправьте остальное отдельной заявкой.");
    var ref = newRef();
    var ctx = {
      ref: ref, name: cut(form.name.value, 60), phone: cut(form.phone.value, 30), address: cut(form.address.value, 300),
      when: cut(form.when.value || "Как можно скорее", 60), comment: cut(form.comment.value, 300), method: method, pay: pay, items: items,
      backup: S.cart, spRaw: load("bs_sp", null), sp: ""
    };
    if (ctx.spRaw && ctx.spRaw.t && Date.now() - ctx.spRaw.at < 14 * 864e5) ctx.sp = ctx.spRaw.t;
    var payload = JSON.stringify(compactOrder(ctx));
    // Способ 1 (кнопка «🛍 Магазин» внизу): sendData, заявка уходит боту сразу.
    // Способ 2 (кнопка меню, инлайн-кнопка, ссылка): Telegram не даёт sendData, поэтому заявка шифруется
    // и уходит боту через почтовый ящик ntfy.sh (relay.js), бот отвечает «принято» с номером.
    // Способ 3 (запасной, если способ 2 недоступен): чат с ботом, заявка в поле ввода, остаётся нажать «Отправить».
    var direct = inTg && !!tg.sendData && !viaMenu() && bytes(payload) <= 4000;
    setAge(true);
    submit.busy = true; mainProgress(true);
    rememberOrder({ r: ref, t: Date.now(), m: method, y: pay, i: items, p: 0 });
    save("bs_sp", null); // привязка к странице общей корзины уходит вместе с заявкой
    S.cart = {}; saveCart(); save("bs_form", { name: form.name.value, phone: form.phone.value, address: form.address.value, when: "", comment: "", method: method, payment: pay });
    if (!direct) return relaySend(ctx);
    try { tg.sendData(payload); } catch (e) { return relaySend(ctx); }
    // sendData закрывает приложение. Если оно ещё открыто, отправляем иначе
    // (если sendData всё же дошёл, бот узнает ту же заявку по коду и не создаст дубль).
    setTimeout(function () { relaySend(ctx); }, 2500);
  }
  function compactOrder(ctx) {
    var o = { v: 1, a: 1, n: ctx.name, p: ctx.phone, d: ctx.address, w: ctx.when, c: ctx.comment, m: ctx.method === "pickup" ? "p" : "d", y: ctx.pay, r: ctx.ref, i: ctx.items };
    if (ctx.sp) o.sp = ctx.sp;
    return o;
  }
  var relayCfg = null;
  function relayConfig() {
    if (relayCfg) return Promise.resolve(relayCfg);
    return fetch("data/relay.json?t=" + Date.now()).then(function (r) { if (!r.ok) throw new Error("cfg"); return r.json(); }).then(function (c) {
      if (!c || !c.server || !c.topic || !c.pub) throw new Error("cfg");
      relayCfg = c; return c;
    });
  }
  function busyScreen(icon, title, sub) {
    view.innerHTML = '<div class="done"><div class="ok">' + icon + "</div><h1>" + esc(title) + '</h1><p class="sub">' + esc(sub) + "</p></div>";
    hideMain();
  }
  function relaySend(ctx) {
    if (!(inTg && tg.initData && window.BSRelay)) return viaChat(ctx);
    busyScreen("⏳", "Отправляем заявку…", "Это занимает несколько секунд.");
    var nonce = BSRelay.rand(16), cfg = null;
    var plain = JSON.stringify({ v: 1, init: tg.initData, k: nonce, o: compactOrder(ctx) });
    relayConfig().then(function (c) { cfg = c; return BSRelay.publish(c, plain); }).then(function () {
      busyScreen("📨", "Заявка отправлена", "Ждём подтверждение от бота…");
      return BSRelay.waitAck(cfg, nonce, 30000);
    }, function () { return "fallback"; }).then(function (ack) {
      if (ack === "fallback") return viaChat(ctx);
      if (ack && ack.ok) return done(ack.number || "");
      if (ack && ack.ok === false) {
        forgetOrder(ctx.ref); S.cart = ctx.backup; saveCart(); if (ctx.spRaw) save("bs_sp", ctx.spRaw); submit.busy = false; mainProgress(false);
        go("#/checkout");
        return setTimeout(function () { fail(ack.error || "Заявка не принята. Проверьте данные и отправьте ещё раз."); }, 200);
      }
      busyScreen("✅", "Заявка отправлена", "Бот передаст её менеджеру, подтверждение с номером BS-… придёт в чат с ботом. Если сообщения нет через несколько минут, напишите @kostinroma.");
      submit.busy = false; mainProgress(false);
      if (inTg) setMain("Закрыть", function () { tg.close(); });
    }).catch(function () { viaChat(ctx); });
  }
  function oneLine(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function chatText(ctx, withList) {
    var L = ["🛒 Заявка Beef Shisha · код " + ctx.ref,
      "Имя: " + oneLine(ctx.name), "Телефон: " + oneLine(ctx.phone),
      "Получение: " + METHODS[ctx.method], "Адрес: " + oneLine(ctx.address),
      "Когда: " + oneLine(ctx.when), "Оплата: " + PAYMENTS[ctx.pay], "Комментарий: " + oneLine(ctx.comment), "18+: да"];
    var pieces = 0;
    ctx.items.forEach(function (it) { pieces += it[1]; });
    L.push("Состав: " + ctx.items.length + " поз., " + pieces + " шт.");
    if (withList) ctx.items.forEach(function (it) { var v = S.byVariant[it[0]]; L.push("• " + (v ? itemTitle(v) : it[0]) + " × " + it[1]); });
    L.push("🔖 BS1 " + ctx.ref + (ctx.sp ? " sp=" + ctx.sp : "") + " " + ctx.items.map(function (it) { return it[0] + "*" + it[1]; }).join(" "));
    return L.join("\n");
  }
  function viaChat(ctx) {
    var text = chatText(ctx, true);
    if (text.length > 3500) text = chatText(ctx, false);
    if (text.length > 3900) {
      forgetOrder(ctx.ref); S.cart = ctx.backup; saveCart(); if (ctx.spRaw) save("bs_sp", ctx.spRaw);
      go("#/checkout");
      return setTimeout(function () { fail("Заявка слишком большая. Сократите комментарий или уберите часть позиций."); }, 200);
    }
    var url = "https://t.me/" + BOT + "?text=" + encodeURIComponent(text);
    chatSent(ctx.ref, text, url);
    openChat(url);
  }
  function openChat(url) {
    try { if (inTg && tg.openTelegramLink) tg.openTelegramLink(url); else window.open(url, "_blank"); }
    catch (e) { try { window.open(url, "_blank"); } catch (e2) {} }
  }
  function chatSent(ref, text, url) {
    view.innerHTML = '<div class="done"><div class="ok">💬</div><h1>Осталось нажать «Отправить»</h1>' +
      '<p class="sub">Прямая отправка сейчас недоступна. Мы открыли чат с @' + BOT + ': заявка <b>' + esc(ref) + '</b> уже в поле ввода. Нажмите «Отправить», и бот передаст её менеджеру. В ответ придёт номер заявки BS-…</p>' +
      '<button class="btn" id="chatAgain" style="width:100%">Открыть чат ещё раз</button>' +
      '<button class="more" id="chatCopy">Скопировать заявку</button>' +
      '<textarea class="input" id="chatText" rows="5" readonly>' + esc(text) + '</textarea>' +
      '<p class="sub">Если в чате вместо поля ввода кнопка START, нажмите её, затем вставьте скопированную заявку и отправьте.</p>' +
      '<a class="more" href="#/catalog" style="display:block;text-align:center">В каталог</a></div>';
    document.getElementById("chatAgain").onclick = function () { openChat(url); };
    document.getElementById("chatCopy").onclick = function () { copyText(text, "Заявка скопирована", "chatText"); };
    if (inTg) setMain("Открыть чат ещё раз", function () { openChat(url); }); else hideMain();
    mainProgress(false); submit.busy = false; haptic("ok");
  }
  function viaMenu() { try { return !!(inTg && tg.initDataUnsafe && tg.initDataUnsafe.query_id); } catch (e) { return false; } }
  function done(number) {
    submit.busy = false; mainProgress(false);
    view.innerHTML = '<div class="done"><div class="ok">✅</div><h1>Заявка ' + esc(number) + ' принята в работу</h1>' +
      '<p class="sub">Менеджер уже получил её. Он свяжется с вами, подтвердит сумму, время и способ оплаты. Подтверждение пришло и в чат с ботом.</p>' +
      '<a class="btn" href="#/catalog">Вернуться в каталог</a></div>';
    if (inTg) setMain("Закрыть", function () { tg.close(); }); else hideMain();
  }

  // ---------- 18+ ----------
  function setAge(v) {
    S.age = !!v; save("bs_age", S.age);
    var c = cloud(); if (c) { try { c.setItem("age", S.age ? "1" : ""); } catch (e) {} }
  }
  function ageScreen(denied) {
    document.getElementById("tabs").innerHTML = "";
    hideMain();
    view.innerHTML = '<div class="gate"><div class="ok">🔞</div>' +
      (denied
        ? "<h1>Магазин доступен только с 18 лет</h1><p class=\"sub\">Табачная продукция продаётся только совершеннолетним.</p>" +
          '<button class="more" data-age="yes">Мне есть 18, я ошибся</button>'
        : "<h1>Вам уже есть 18 лет?</h1><p class=\"sub\">В магазине табачная продукция. Она продаётся только совершеннолетним.</p>" +
          '<button class="btn" data-age="yes" style="width:100%">Да, мне есть 18</button><button class="more" data-age="no">Нет</button>') +
      "</div>";
  }

  // ---------- Мои заказы (хранятся у покупателя: в телефоне и в облаке Telegram) ----------
  function itemTitle(v) { var f = v.flavor; return f.brand.name + (f.brand.lines.length > 1 ? " · " + f.line.name : "") + " · " + f.ru + (v.size ? " · " + v.size : ""); }
  function saveOrders() {
    S.orders.sort(function (a, b) { return b.t - a.t; });
    S.orders = S.orders.slice(0, 30);
    save("bs_orders", S.orders);
    var c = cloud(); if (!c) return;
    var list = S.orders.slice(0, 8), s = JSON.stringify(list);
    while (s.length > 4000 && list.length > 1) { list.pop(); s = JSON.stringify(list); }
    try { c.setItem("orders", s.length > 4000 ? "[]" : s); } catch (e) {}
  }
  function rememberOrder(o) { S.orders = S.orders.filter(function (x) { return x.r !== o.r; }); S.orders.unshift(o); saveOrders(); }
  function forgetOrder(ref) { S.orders = S.orders.filter(function (x) { return x.r !== ref; }); saveOrders(); }
  function mergeOrders(list) {
    if (!Array.isArray(list)) return;
    var have = {}; S.orders.forEach(function (o) { have[o.r] = 1; });
    list.forEach(function (o) { if (o && o.r && !have[o.r] && Array.isArray(o.i)) S.orders.push(o); });
    S.orders.sort(function (a, b) { return b.t - a.t; });
    save("bs_orders", S.orders);
  }
  function when(t) {
    try { return new Date(t).toLocaleString("ru-RU", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " (Нячанг)"; }
    catch (e) { return new Date(t).toLocaleString("ru-RU"); }
  }
  function ordersPage() {
    var html = crumbs([["Главная", "#/"], ["Мои заказы", ""]]) + "<h1>Мои заказы</h1>";
    if (!S.orders.length) {
      view.innerHTML = html + '<div class="empty">Заявок пока нет.<br><br><a class="btn" href="#/catalog">В каталог</a></div>';
      cartMain(); return;
    }
    html += '<p class="sub">Номер заявки (BS-…) бот присылает в чат сразу после отправки. Здесь заявка видна по коду из магазина.</p>';
    S.orders.forEach(function (o) {
      var pieces = 0;
      var rows = o.i.map(function (it) {
        pieces += it[1];
        var v = S.byVariant[it[0]];
        return "<li>" + (v ? esc(itemTitle(v)) : "Позиция больше не продаётся") + " × <b>" + it[1] + "</b></li>";
      }).join("");
      html += '<div class="box order"><div class="sum"><b>Заявка · код ' + esc(o.r) + '</b><span class="status">'+(o.p ? "через чат с ботом" : "отправлена")+'</span></div>' +
        '<div class="sub">' + esc(when(o.t)) + " · " + esc(METHODS[o.m] || METHODS.delivery) + " · " + esc(PAYMENTS[o.y] || PAYMENTS.ask) + "</div>" +
        "<ol>" + rows + "</ol>" +
        '<div class="sum"><span>' + o.i.length + " поз.</span><span>" + pieces + " шт.</span></div>" +
        '<button class="more" data-repeat="' + esc(o.r) + '">Повторить: положить в корзину</button></div>';
    });
    view.innerHTML = html;
    cartMain();
  }
  function repeatOrder(ref) {
    var o = S.orders.filter(function (x) { return x.r === ref; })[0];
    if (!o) return;
    var added = 0;
    o.i.forEach(function (it) { if (S.byVariant[it[0]]) { S.cart[it[0]] = Math.min(99, (S.cart[it[0]] || 0) + it[1]); added++; } });
    saveCart(); haptic("ok");
    toast(added ? "Добавлено в корзину: " + added + " поз." : "Этих позиций уже нет в каталоге");
    if (added) go("#/cart");
  }

  // ---------- Контакты ----------
  function infoPage() {
    var shop = S.data.shop;
    var html = crumbs([["Главная", "#/"], ["Контакты", ""]]) + "<h1>Контакты</h1>" +
      '<div class="box"><div class="sum"><span>Telegram</span><a href="https://t.me/kostinroma" data-tg="https://t.me/kostinroma"><b>@kostinroma</b></a></div></div>' +
      '<button class="btn" data-tg="https://t.me/kostinroma" style="width:100%">✈️ Написать @kostinroma</button>' +
      '<div class="box"><b>Доставка</b><p class="sub">Курьером по городу ' + esc(shop.city) + ". Время и стоимость доставки менеджер подтвердит после заявки. Возможен самовывоз.</p>" +
      "<b>Оплата</b><p class=\"sub\">Наличными при получении или переводом. В приложении деньги не списываются: способ оплаты менеджер подтвердит вместе с заявкой.</p>" +
      "<b>Как оформить</b><p class=\"sub\">Соберите корзину и отправьте заявку из магазина, открытого кнопкой «🛍 Магазин» в чате с ботом @" + esc(shop.bot) + ".</p></div>" +
      '<p class="note">Табачная продукция только для лиц старше 18 лет. Фото и описания взяты с официальных сайтов производителей.</p>';
    view.innerHTML = html;
    cartMain();
  }

  // ---------- Поделиться корзиной ----------
  // Код: «a» и по 3 символа на позицию (номер товара в каталоге base36 из 2 знаков + количество 1–35).
  function cartCode() {
    if (S.order.length > 1296) return "";
    var s = "a";
    cartLines().forEach(function (l) {
      if (!l.v || S.idx[l.id] == null) return;
      s += ("0" + S.idx[l.id].toString(36)).slice(-2) + Math.max(1, Math.min(35, l.n)).toString(36);
    });
    return s.length > 1 ? s : "";
  }
  function decodeCart(code) {
    if (!/^a(?:[0-9a-z]{3})+$/.test(code || "")) return null;
    var out = {}, n = 0;
    for (var k = 1; k < code.length; k += 3) {
      var v = S.order[parseInt(code.substr(k, 2), 36)], q = parseInt(code.charAt(k + 2), 36);
      if (v && q > 0) { out[v.id] = Math.min(99, (out[v.id] || 0) + q); n++; }
    }
    return n ? out : null;
  }
  function botLink(code) { return code && ("c_" + code).length <= 64 ? "https://t.me/" + BOT + "?start=c_" + code : "https://t.me/" + BOT; }
  function pagesLink(code) { return location.origin + location.pathname + "#cart=" + code; }
  function shareSheet() {
    var code = cartCode();
    if (!code) { toast("Не получилось собрать ссылку"); return; }
    var fits = ("c_" + code).length <= 64;
    var fallback = fits ? botLink(code) : pagesLink(code);
    var items = cartLines().filter(function (l) { return l.v; }).map(function (l) { return [l.id, Math.min(99, l.n)]; });
    var sheet = document.getElementById("sheet");
    sheet.innerHTML = '<div class="panel"><h3>Поделиться корзиной</h3><p class="sub">Готовим страницу вашей корзины…</p></div>';
    sheet.hidden = false;
    sheet.onclick = function (e) { if (e.target === sheet) sheet.hidden = true; };
    // Страница корзины делается ботом (релей, тип share). Не получилось: обычная ссылка на бота.
    if (!(inTg && tg.initData && window.BSRelay) || items.length > 40) return renderShare(fallback, false, fits);
    var nonce = BSRelay.rand(16), cfg = null;
    relayConfig().then(function (c) {
      cfg = c;
      return BSRelay.publish(c, JSON.stringify({ v: 1, init: tg.initData, k: nonce, t: "share", o: { i: items } }));
    }).then(function () { return BSRelay.waitAck(cfg, nonce, 20000); }, function () { return null; }).then(function (ack) {
      if (ack && ack.ok && ack.url) renderShare(ack.url, true, true); else renderShare(fallback, false, fits);
    }).catch(function () { renderShare(fallback, false, fits); });
  }
  function renderShare(link, page, fits) {
    var sheet = document.getElementById("sheet");
    var text = "Моя корзина в Beef Shisha: " + cartCount() + " шт. Откройте ссылку: " + (page ? "там фото и кнопка «Заказать»." : "корзина подставится в магазин.");
    sheet.innerHTML = '<div class="panel"><h3>Поделиться корзиной</h3><p class="sub">' +
      (page ? "Это страница вашей корзины с фото. Получатель нажмёт кнопку и сразу попадёт в магазин с этой корзиной. Страница удалится сама после доставки или отмены заказа."
        : fits ? "Ссылка откроет бота @" + BOT + ", а магазин сразу покажет эту корзину."
        : "Корзина большая для ссылки на бота (до 20 позиций): ссылка откроет её на сайте магазина, оттуда можно перейти в бота.") +
      '</p><input class="input" id="shareLink" readonly value="' + esc(link) + '">' +
      '<button class="btn" id="shareTg" style="width:100%;margin-top:10px">Отправить в Telegram</button>' +
      '<button class="more" id="shareCopy">Скопировать ссылку</button></div>';
    sheet.hidden = false;
    sheet.onclick = function (e) {
      if (e.target === sheet) { sheet.hidden = true; return; }
      if (e.target.id === "shareTg") {
        var u = "https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent(text);
        try { if (inTg && tg.openTelegramLink) tg.openTelegramLink(u); else window.open(u, "_blank"); } catch (err) { window.open(u, "_blank"); }
      } else if (e.target.id === "shareCopy") copyText(link);
    };
  }
  function copyText(t, okMsg, elId) {
    function ok() { toast(okMsg || "Ссылка скопирована"); haptic("ok"); }
    function manual() {
      var el = document.getElementById(elId || "shareLink");
      if (el) { el.focus(); el.select(); try { if (document.execCommand("copy")) return ok(); } catch (e) {} }
      toast("Выделите текст и скопируйте");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, manual); else manual();
  }
  function incomingCart() {
    var code = null, fromHash = false;
    try { var spq = new URLSearchParams(location.search).get("sp"); if (spq && /^[a-z0-9]{6,16}$/.test(spq)) save("bs_sp", { t: spq, at: Date.now() }); } catch (e) {}
    try { code = new URLSearchParams(location.search).get("cart"); } catch (e) {}
    var m = /^#cart=([0-9a-z]+)/.exec(location.hash || "");
    if (m) { code = m[1]; fromHash = true; }
    if (!code) return;
    if (fromHash) { try { history.replaceState(null, "", location.pathname + location.search + "#/cart"); } catch (e) { location.hash = "#/cart"; } }
    var seen = load("bs_imported", []);
    if (!fromHash && seen.indexOf(code) !== -1) return; // ссылка уже открывалась: кнопка внизу хранит её до следующего /start
    seen.push(code); save("bs_imported", seen.slice(-30));
    var items = decodeCart(code);
    if (!items) { toast("Ссылка на корзину устарела"); return; }
    S.pendingCart = items;
  }
  function applyShared(items) {
    var ids = Object.keys(items), pieces = 0;
    ids.forEach(function (id) { pieces += items[id]; });
    if (!cartCount()) { S.cart = items; saveCart(); toast("Корзина из ссылки загружена"); go("#/cart"); return; }
    var sheet = document.getElementById("sheet");
    sheet.innerHTML = '<div class="panel"><h3>Корзина по ссылке</h3><p class="sub">' + ids.length + " поз., " + pieces + " шт. В вашей корзине уже " + cartCount() + " шт.</p>" +
      '<button class="btn" data-sc="replace" style="width:100%">Заменить мою корзину</button>' +
      '<button class="more" data-sc="merge">Добавить к моей</button><button class="more" data-sc="keep">Оставить мою</button></div>';
    sheet.hidden = false;
    sheet.onclick = function (e) {
      var b = e.target.closest("[data-sc]");
      if (!b && e.target !== sheet) return;
      var how = b ? b.dataset.sc : "keep";
      if (how === "replace") S.cart = items;
      if (how === "merge") ids.forEach(function (id) { S.cart[id] = Math.min(99, (S.cart[id] || 0) + items[id]); });
      if (how !== "keep") { saveCart(); toast("Корзина обновлена"); }
      sheet.hidden = true;
      go("#/cart");
    };
  }

  // ---------- События ----------
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-add],[data-fav],[data-inc],[data-dec],[data-del],[data-link],[data-tg],[data-age],[data-repeat]");
    if (!t) return;
    e.preventDefault();
    if (t.dataset.add) { var id = t.dataset.add; S.cart[id] = Math.min(99, (S.cart[id] || 0) + 1); saveCart(); haptic("ok"); toast("Добавлено в корзину"); t.textContent = "✓ В корзине"; t.classList.add("in"); cartMain(); }
    else if (t.dataset.fav) { var fid = t.dataset.fav, i = S.fav.indexOf(fid); if (i === -1) { S.fav.unshift(fid); toast("Добавлено в избранное"); } else { S.fav.splice(i, 1); toast("Убрано из избранного"); } save("bs_fav", S.fav); badges(); haptic("light"); t.textContent = i === -1 ? "♥" : "♡"; }
    else if (t.dataset.inc) { S.cart[t.dataset.inc] = Math.min(99, S.cart[t.dataset.inc] + 1); saveCart(); haptic("light"); cart(); }
    else if (t.dataset.dec) { var k = t.dataset.dec; if (S.cart[k] > 1) S.cart[k]--; else delete S.cart[k]; saveCart(); haptic("light"); cart(); }
    else if (t.dataset.del) { delete S.cart[t.dataset.del]; saveCart(); cart(); }
    else if (t.dataset.link) openLink(t.dataset.link);
    else if (t.dataset.age) { if (t.dataset.age === "yes") { setAge(true); haptic("ok"); render(); } else { haptic("error"); ageScreen(true); } }
    else if (t.dataset.repeat) repeatOrder(t.dataset.repeat);
    else if (t.dataset.tg) { try { if (inTg && tg.openTelegramLink) tg.openTelegramLink(t.dataset.tg); else openLink(t.dataset.tg); } catch (err) { openLink(t.dataset.tg); } }
  });
  document.getElementById("searchForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = document.getElementById("q").value.trim();
    document.getElementById("q").blur();
    S.shown = PAGE;
    go(v ? "#/catalog?q=" + encodeURIComponent(v) : "#/catalog");
  });
  var typing;
  document.getElementById("q").addEventListener("input", function () {
    clearTimeout(typing);
    var v = this.value.trim();
    typing = setTimeout(function () { if (v.length >= 2) { S.shown = PAGE; go("#/catalog?q=" + encodeURIComponent(v)); } }, 350);
  });
  document.getElementById("mainbtn").addEventListener("click", onMain);
  window.addEventListener("hashchange", function () { if (!/#\/catalog|#\/brand|#\/line|#\/fav/.test(location.hash)) S.shown = PAGE; render(); });

  if (tg) {
    try {
      tg.ready(); tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor("bg_color");
      if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      tg.MainButton.onClick(onMain);
      tg.BackButton.onClick(back);
    } catch (e) {}
  }
  // Корзина дублируется в облачное хранилище Telegram: она общая для всех запусков магазина (меню, кнопка внизу, чат).
  function cloud() { try { return inTg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast("6.9") ? tg.CloudStorage : null; } catch (e) { return null; } }
  function pushCloud() {
    var c = cloud(); if (!c) return;
    var s = Object.keys(S.cart).map(function (k) { return k + ":" + S.cart[k]; }).join(";");
    try { c.setItem("cart", s.length > 3500 ? "" : s); } catch (e) {}
  }
  function pullCloud(done) {
    var c = cloud(); if (!c) return done();
    var fin = false, t = setTimeout(function () { if (!fin) { fin = true; done(); } }, 1500);
    try {
      c.getItems(["cart", "age", "orders"], function (err, vals) {
        if (fin) return; fin = true; clearTimeout(t);
        vals = (!err && vals) || {};
        if (vals.cart && !cartCount()) {
          vals.cart.split(";").forEach(function (p) { var a = p.split(":"); var n = parseInt(a[1], 10); if (a[0] && n > 0) S.cart[a[0]] = Math.min(99, n); });
        }
        if (vals.age === "1" && !S.age) { S.age = true; save("bs_age", true); }
        if (vals.orders) { try { mergeOrders(JSON.parse(vals.orders)); } catch (e) {} }
        done();
      });
    } catch (e) { if (!fin) { fin = true; clearTimeout(t); done(); } }
  }
  fetch("data/catalog.json").then(function (r) { return r.json(); }).then(function (data) {
    return new Promise(function (resolve) { pullCloud(function () { resolve(data); }); });
  }).then(function (data) {
    index(data);
    Object.keys(S.cart).forEach(function (id) { if (!S.byVariant[id]) delete S.cart[id]; });
    S.fav = S.fav.filter(function (id) { return S.byFlavor[id]; });
    incomingCart();
    badges();
    render();
  }).catch(function () { view.innerHTML = '<div class="empty">Не удалось загрузить каталог. Закройте и откройте магазин ещё раз.</div>'; });
})();

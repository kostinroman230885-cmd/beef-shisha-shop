(function () {
  "use strict";
  var tg = window.Telegram && window.Telegram.WebApp;
  var inTg = !!(tg && tg.initData);
  var view = document.getElementById("view");
  // ---------- Язык (RU / EN) ----------
  // Порядок: ?lang=en|ru в адресе, выбор в localStorage (bs_lang), язык Telegram, язык браузера вне Telegram, иначе ru.
  var CIS = /^(ru|uk|be|kk)/i;
  var LANG = detectLang();
  var EN = null; // переводы каталога (data/catalog_en.json), грузятся только для английского
  function detectLang() {
    try { var q = new URLSearchParams(location.search).get("lang"); if (q === "en" || q === "ru") { localStorage.setItem("bs_lang", JSON.stringify(q)); return q; } } catch (e) {}
    try { var st = JSON.parse(localStorage.getItem("bs_lang")); if (st === "en" || st === "ru") return st; } catch (e) {}
    try { var c = tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.language_code; if (c) return CIS.test(c) ? "ru" : "en"; } catch (e) {}
    try { if (!(tg && tg.initData) && navigator.language) return CIS.test(navigator.language) ? "ru" : "en"; } catch (e) {}
    return "ru";
  }
  function isEn() { return LANG === "en"; }
  function T(ru, en) { return LANG === "en" ? en : ru; }
  var LEVELS, PAYMENTS, METHODS;
  function consts() {
    LEVELS = { light: [T("Лёгкая", "Light"), "#2ea043"], medium: [T("Средняя", "Medium"), "#d29922"], strong: [T("Крепкая", "Strong"), "#e0532f"] };
    PAYMENTS = { cash: T("Наличными при получении", "Cash on delivery"), transfer: T("Переводом", "Bank transfer"), ask: T("Уточнить у менеджера", "Discuss with the manager") };
    METHODS = { delivery: T("Доставка курьером", "Courier delivery"), pickup: T("Самовывоз", "Pickup") };
  }
  consts();
  var PAGE = 24;
  var S = {
    data: null, flavors: [], byFlavor: {}, byVariant: {}, brands: {}, lines: {},
    cart: load("bs_cart", {}), fav: load("bs_fav", []), age: load("bs_age", false),
    shown: PAGE, me: null, stack: []
  };
  var BOT = "beefshisha_bot";
  var mainHandler = null;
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
          f.title = f.ru; f.alt = f.en; f.dtext = f.desc; f.str = f.strength;
          f.sizes = f.variants.map(function (v) { return v.size; }).filter(Boolean);
          f.cover = null;
          f.variants.forEach(function (v) { v.flavor = f; S.byVariant[v.id] = v; S.idx[v.id] = S.order.length; S.order.push(v); if (!f.cover && v.img) f.cover = v.img; });
          S.byFlavor[f.id] = f; S.flavors.push(f);
        });
      });
    });
  }
  // Подписи каталога на выбранном языке: f.title (название), f.alt (второе название), f.dtext, f.str, l.title, b.title.
  function localize() {
    var en = isEn() && EN;
    S.data.brands.forEach(function (b) {
      b.title = en && EN.brands[b.id] || b.name;
      b.lines.forEach(function (l) {
        var le = en && EN.lines[l.id] || {};
        l.title = le.n || l.name; l.str = le.s || l.strength;
        l.flavors.forEach(function (f) {
          var fe = en && EN.flavors[f.id] || {};
          if (en) {
            f.title = fe.n || f.en || f.ru;
            f.alt = f.title !== f.ru ? f.ru : "";
            f.dtext = fe.d || f.desc; f.str = fe.s || f.strength;
            if (!f.hayEn) f.hayEn = norm((fe.n || "") + " " + (le.n || "") + " " + (EN.brands[b.id] || ""));
          } else { f.title = f.ru; f.alt = f.en; f.dtext = f.desc; f.str = f.strength; }
        });
      });
    });
  }
  function sz(size) { if (!size) return ""; if (isEn()) { var m = /^(\d+)\s*г$/.exec(size); if (m) return m[1] + " g"; if (EN && EN.sizes[size]) return EN.sizes[size]; } return size; }
  function city() { return isEn() && EN && EN.shop.city || S.data.shop.city; }
  function loadEn() {
    if (EN) return Promise.resolve(EN);
    return fetch("data/catalog_en.json?v=" + (window.BS_V || "1")).then(function (r) { if (!r.ok) throw new Error("en"); return r.json(); }).then(function (d) { EN = d; return d; }).catch(function () { EN = { shop: {}, brands: {}, lines: {}, flavors: {}, sizes: {} }; return EN; });
  }
  function staticTexts() {
    document.documentElement.lang = LANG;
    document.title = T("Beef Shisha · Магазин", "Beef Shisha · Shop");
    var q = document.getElementById("q"); if (q) q.placeholder = T("Поиск: вкус, бренд, линейка", "Search: flavor, brand, line");
    var fv = document.querySelector('a[href="#/fav"]'); if (fv) fv.setAttribute("aria-label", T("Избранное", "Favorites"));
    var ct = document.querySelector('a[href="#/cart"]'); if (ct) ct.setAttribute("aria-label", T("Корзина", "Cart"));
    var sw = document.getElementById("lang");
    if (sw) sw.innerHTML = '<button type="button" data-lang="ru" class="' + (isEn() ? "" : "on") + '">RU</button><button type="button" data-lang="en" class="' + (isEn() ? "on" : "") + '">EN</button>';
  }
  function setLang(l) {
    if (l !== "ru" && l !== "en") return;
    try { localStorage.setItem("bs_lang", JSON.stringify(l)); } catch (e) {}
    if (l === LANG) { staticTexts(); return; }
    LANG = l; consts(); haptic("light");
    (l === "en" ? loadEn() : Promise.resolve()).then(function () {
      staticTexts();
      if (S.data) { localize(); render(); } else ageScreen();
    });
  }
  function grams(size) { var m = /^(\d+)\s*г$/.exec(size || ""); return m ? +m[1] : null; }
  function lineLabel(f) { return f.brand.lines.length > 1 ? f.brand.title + " · " + f.line.title : f.brand.title; }
  function cartCount() { var n = 0; for (var k in S.cart) n += S.cart[k]; return n; }
  function inCart(f) { return f.variants.some(function (v) { return S.cart[v.id]; }); }
  function isFav(f) { return S.fav.indexOf(f.id) !== -1; }
  function saveCart() { save("bs_cart", S.cart); badges(); if (typeof pushCloud === "function") pushCloud(); }
  function badges() {
    document.getElementById("cartCount").textContent = cartCount() || "";
    document.getElementById("favCount").textContent = S.fav.length || "";
  }
  function priceLabel(v) { return v && v.price != null ? Number(v.price).toLocaleString(isEn() ? "en-US" : "ru-RU") + " ₫" : T("Цена по запросу", "Price on request"); }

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
    if (n) setMain(T("Корзина · " + n + " шт.", "Cart · " + n + " pcs"), function () { go("#/cart"); }); else hideMain();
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
    else if (p[0] === "wholesale") wholesale(r.q);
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
    var html = '<a class="tab' + (!p.length ? " on" : "") + '" href="#/">' + T("Главная", "Home") + '</a>' +
      '<a class="tab' + (cur === "all" ? " on" : "") + '" href="#/catalog">' + T("Весь каталог", "Full catalog") + '</a>' +
      '<a class="tab' + (p[0] === "wholesale" ? " on" : "") + '" href="#/wholesale">' + T("Оптовый заказ", "Wholesale order") + '</a>';
    S.data.brands.forEach(function (b) { html += '<a class="tab' + (cur === b.id ? " on" : "") + '" href="#/brand/' + b.id + '">' + esc(b.title) + "</a>"; });
    html += '<a class="tab' + (p[0] === "orders" ? " on" : "") + '" href="#/orders">' + T("Мои заказы", "My orders") + '</a>' +
      '<a class="tab' + (p[0] === "info" ? " on" : "") + '" href="#/info">' + T("Контакты", "Contacts") + '</a>';
    document.getElementById("tabs").innerHTML = html;
  }

  function crumbs(items) {
    return '<div class="crumbs">' + items.map(function (it, i) {
      var last = i === items.length - 1;
      return (last || !it[1] ? "<span>" + esc(it[0]) + "</span>" : '<a href="' + it[1] + '">' + esc(it[0]) + "</a>") + (last ? "" : "<span>›</span>");
    }).join("") + "</div>";
  }

  function placeholder(f, big) {
    var initials = (f.brand.title || f.brand.name).replace(/[^A-Za-zА-Яа-я]/g, "").slice(0, 2).toUpperCase();
    return '<div class="ph"><b>' + esc(initials) + "</b>" + (big ? T("Фото от производителя пока нет", "No photo from the manufacturer yet") : T("нет фото", "no photo")) + "</div>";
  }
  function imgTag(img, f, size, big) {
    if (!img) return placeholder(f, big);
    return '<img loading="lazy" decoding="async" src="' + img[size] + '" alt="' + esc(f.title) + '">';
  }

  function card(f) {
    var lv = LEVELS[f.level];
    var sizes = f.sizes.length ? f.sizes.map(sz).join(" · ") : "";
    var one = f.variants.length === 1;
    var added = inCart(f);
    return '<div class="card">' +
      '<a href="#/p/' + f.id + '">' + imgTag(f.cover, f, "s") + "</a>" +
      (lv ? '<span class="badge" style="background:' + lv[1] + '">' + lv[0] + "</span>" : "") +
      '<button class="fav" data-fav="' + f.id + '">' + (isFav(f) ? "♥" : "♡") + "</button>" +
      '<a class="body" href="#/p/' + f.id + '"><span class="name">' + esc(f.title) + "</span>" +
      '<span class="meta">' + esc(lineLabel(f)) + "</span>" +
      (sizes ? '<span class="meta">' + esc(sizes) + "</span>" : "") +
      '<span class="price">' + priceLabel(f.variants[0]) + "</span></a>" +
      '<div style="padding:0 10px 10px">' +
      (one ? '<button class="add' + (added ? " in" : "") + '" style="width:100%" data-add="' + f.variants[0].id + '">' + (added ? T("✓ В корзине", "✓ In cart") : T("В корзину", "Add to cart")) + "</button>"
           : '<a class="add' + (added ? " in" : "") + '" style="display:block;text-align:center" href="#/p/' + f.id + '">' + (added ? T("✓ В корзине", "✓ In cart") : T("Выбрать фасовку", "Choose size")) + "</a>") +
      "</div></div>";
  }

  // ---------- Главная ----------
  function home() {
    var html = '<section class="hero"><h1>' + T("Табак и кальяны с доставкой", "Hookah tobacco and hookahs, delivered") + '</h1>' +
      "<p>" + esc(city()) + T(". Соберите корзину, менеджер подтвердит сумму и время доставки.", ". Build your cart and the manager will confirm the total and delivery time.") + "</p>" +
      '<a class="btn" href="#/catalog">' + T("Смотреть каталог", "Browse catalog") + '</a> ' +
      '<a class="btn ghost" href="#/wholesale">' + T("Оптовый заказ", "Wholesale order") + '</a></section>';
    html += "<h2>" + T("Бренды", "Brands") + "</h2><div class=\"grid\">";
    S.data.brands.forEach(function (b) {
      var cover = null;
      b.lines.some(function (l) { return l.flavors.some(function (f) { if (f.cover) { cover = f.cover; return true; } return false; }); });
      html += '<a class="brand" href="#/brand/' + b.id + '">' +
        (cover ? '<div class="bimg" style="background-image:url(' + cover.s + ')"></div>' : '<div class="bimg ph"><b>' + esc(b.title.slice(0, 2).toUpperCase()) + "</b></div>") +
        "<b>" + esc(b.title) + "</b><span>" + (isEn() ? b.count + " items · " + b.lines.length + (b.lines.length === 1 ? " line" : " lines") : b.count + " позиций · " + b.lines.length + (b.lines.length === 1 ? " линейка" : " линеек")) + "</span></a>";
    });
    html += "</div><h2>" + T("Подбор по крепости", "Shop by strength") + "</h2><div class=\"chips\">";
    Object.keys(LEVELS).forEach(function (k) {
      var n = S.flavors.filter(function (f) { return f.level === k; }).length;
      html += '<a class="chip" href="#/catalog?level=' + k + '"><span style="color:' + LEVELS[k][1] + '">●</span> ' + LEVELS[k][0] + " · " + n + "</a>";
    });
    html += "</div>";
    var fav = S.flavors.filter(isFav);
    if (fav.length) {
      html += "<h2>" + T("Избранное", "Favorites") + "</h2><div class=\"hscroll\">" + fav.slice(0, 10).map(card).join("") + "</div>";
    }
    html += '<h2>' + T("Покупателю", "For customers") + '</h2><div class="grid">' +
      '<a class="brand" href="#/orders"><div class="bimg ph"><b>📦</b></div><b>' + T("Мои заказы", "My orders") + '</b><span>' + S.orders.length + T(" в истории", " in history") + "</span></a>" +
      '<a class="brand" href="#/info"><div class="bimg ph"><b>🧭</b></div><b>' + T("Контакты", "Contacts") + '</b><span>' + T("Доставка, оплата, связь", "Delivery, payment, contact") + '</span></a></div>';
    html += '<p class="note">' + T("Фото и описания взяты с официальных сайтов производителей. Табачная продукция только для лиц старше 18 лет.", "Photos and descriptions come from the manufacturers' official websites. Tobacco products are for adults 18+ only.") + '</p>';
    view.innerHTML = html;
    cartMain();
  }


  // ---------- Оптовая форма: поиск вкуса и выбор фасовки ----------
  // Фасовки по приоритету: 100 г, 80 г, 200 г, затем остальные в исходном порядке.
  var PACK_PRIORITY = [100, 80, 200];
  function packRank(v) { var g = grams(v.size); var i = PACK_PRIORITY.indexOf(g); return i === -1 ? PACK_PRIORITY.length : i; }
  function orderedPacks(f) {
    return f.variants.map(function (v, i) { return { v: v, i: i }; }).sort(function (a, b) {
      return packRank(a.v) - packRank(b.v) || a.i - b.i;
    }).map(function (x) { return x.v; });
  }
  function wholesaleFind(text) {
    var words = norm(text).split(" ").filter(Boolean);
    if (!words.length) return [];
    return S.flavors.filter(function (f) {
      if (f.brand.id === "hookahs" || f.brand.id === "bowls") return false;
      var hay = norm(f.name) + " " + norm(f.title) + " " + (f.hayEn || "");
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    });
  }
  function wholesaleRows(text) {
    if (!norm(text)) return '<div class="note">' + T("Начните вводить название вкуса, например «мята» или «клубника».", "Start typing a flavor name, for example “mint” or “strawberry”.") + '</div>';
    var list = wholesaleFind(text);
    if (!list.length) return '<div class="empty">' + T("Ничего не нашлось. Попробуйте часть слова.", "Nothing found. Try part of the word.") + '</div>';
    var html = '<div class="count" style="margin:6px 0">' + T("Найдено: ", "Found: ") + list.length + " " + plural(list.length) + '</div>';
    list.forEach(function (f) {
      html += '<div class="witem"><div class="whead">' + (f.cover ? '<img class="thumb" loading="lazy" src="' + f.cover.s + '" alt="">' : '') +
        '<a class="info" href="#/p/' + f.id + '"><b>' + esc(f.title) + '</b><span>' + esc(lineLabel(f)) + (f.str ? ' · ' + esc(f.str) : '') + '</span></a></div><div class="wpacks">';
      orderedPacks(f).forEach(function (v) {
        var inCart = S.cart[v.id] || 0;
        var label = v.size ? sz(v.size) : T("без фасовки", "no size");
        html += '<div class="wpack' + (inCart ? ' in' : '') + '"><span class="wsize">' + esc(label) + (inCart ? ' <small>' + T("в корзине: ", "in cart: ") + inCart + '</small>' : '') + '</span>' +
          (v.inStock
            ? '<span class="stepper"><button type="button" data-wq="-1">−</button><span class="wqn">1</span><button type="button" data-wq="1">+</button></span>' +
              '<button type="button" class="add" data-wadd="' + esc(v.id) + '">' + T("В корзину", "Add") + '</button>'
            : '<span class="sub" style="margin:0">' + T("Нет в наличии", "Out of stock") + '</span>') +
          '</div>';
      });
      html += '</div></div>';
    });
    return html;
  }
  function wholesale(q) {
    var text = q.get("q") || S.wq || "";
    S.wq = text;
    var html = crumbs([[T("Главная", "Home"), "#/"], [T("Оптовый заказ", "Wholesale order"), ""]]) + "<h1>" + T("Оптовый заказ", "Wholesale order") + "</h1>" +
      '<p class="sub">' + T("Введите вкус, выберите фасовку и количество. Всё попадает в общую корзину, заявка оформляется как обычно.", "Type a flavor, choose the size and quantity. Everything goes to the same cart, and the order is placed as usual.") + '</p>' +
      '<input class="input" id="wq" type="search" autocomplete="off" enterkeyhint="search" placeholder="' + T("Вкус, например: мята", "Flavor, for example: mint") + '" value="' + esc(text) + '">' +
      '<div id="wresults">' + wholesaleRows(text) + '</div>' +
      '<div style="height:10px"></div><a class="more" href="#/cart">🛒 ' + T("Перейти в корзину", "Go to cart") + ' <b id="wcart">' + (cartCount() || "") + '</b></a>';
    view.innerHTML = html;
    var input = document.getElementById("wq");
    input.addEventListener("input", function () {
      S.wq = input.value;
      document.getElementById("wresults").innerHTML = wholesaleRows(S.wq);
    });
    document.getElementById("wresults").addEventListener("click", function (e) {
      var qb = e.target.closest("[data-wq]");
      if (qb) {
        var span = qb.parentNode.querySelector(".wqn");
        var n = (+span.textContent || 1) + (+qb.dataset.wq);
        span.textContent = Math.min(99, Math.max(1, n));
        return;
      }
      var ab = e.target.closest("[data-wadd]");
      if (!ab) return;
      var id = ab.dataset.wadd;
      if (!S.byVariant[id]) return;
      var qty = +ab.parentNode.querySelector(".wqn").textContent || 1;
      S.cart[id] = Math.min(99, (S.cart[id] || 0) + qty);
      saveCart(); haptic("ok"); toast(T("Добавлено в корзину: ", "Added to cart: ") + qty);
      document.getElementById("wresults").innerHTML = wholesaleRows(S.wq);
      var wc = document.getElementById("wcart"); if (wc) wc.textContent = cartCount() || "";
      cartMain();
    });
    cartMain();
  }

  // ---------- Каталог с фильтрами ----------
  // Несколько значений одного фильтра через «|» (в значениях «|» не бывает). Одиночное старое значение тоже читается.
  function multi(q, key) { var raw = q.get(key) || ""; return raw ? raw.split("|").filter(Boolean) : []; }
  function noteKey(n) { return norm(n); }
  function flavorNotes(f) { return (f.notes || []).map(noteKey); }
  function noteLabel(key) {
    if (!isEn()) return key;
    for (var i = 0; i < S.flavors.length; i++) {
      var f = S.flavors[i];
      if (!f.notes || !f.notesEn) continue;
      for (var j = 0; j < f.notes.length; j++) if (noteKey(f.notes[j]) === key) return f.notesEn[j] || key;
    }
    return key;
  }
  function fedotovText(l) {
    if (!l || !l.fedotov) return "";
    var band = l.fedotov.band === "ниже среднего" ? T("ниже среднего", "below average")
      : l.fedotov.band === "выше среднего" ? T("выше среднего", "above average")
      : l.fedotov.band === "крепкий" ? T("крепкий", "strong")
      : l.fedotov.band === "средний" ? T("средний", "medium") : l.fedotov.band;
    return "Fedotov Index: " + l.fedotov.score + "/100 · " + band;
  }
  function lineNoteText(l) {
    if (!l || !l.strengthNote) return "";
    return T("Крепость линейки по данным производителя: ", "Line strength according to the manufacturer: ") + (l.strengthNote === "около средней" ? T("около средней", "around medium") : l.strengthNote);
  }

  function listing(q) {
    var brand = S.brands[q.get("brand") || ""] || null;
    var lineIds = multi(q, "line").filter(function (id) { return S.lines[id]; });
    var line = lineIds.length === 1 ? S.lines[lineIds[0]] : null;
    if (line) brand = line.brand;
    var sizes = multi(q, "size");
    var levels = multi(q, "level").filter(function (k) { return LEVELS[k]; });
    var brands = multi(q, "brands").filter(function (id) { return S.brands[id]; });
    var notes = multi(q, "note");
    var sort = q.get("sort") || "";
    var text = q.get("q") || "";
    var favOnly = q.get("fav") === "1";
    var list = S.flavors.filter(function (f) {
      if (brand && f.brand !== brand) return false;
      if (!brand && brands.length && brands.indexOf(f.brand.id) === -1) return false;
      if (lineIds.length && lineIds.indexOf(f.line.id) === -1) return false;
      if (levels.length && levels.indexOf(f.level) === -1) return false;
      if (sizes.length && !sizes.some(function (sz0) { return f.sizes.indexOf(sz0) !== -1; })) return false;
      if (notes.length) { var fn = flavorNotes(f); if (!notes.some(function (n) { return fn.indexOf(n) !== -1; })) return false; }
      if (favOnly && !isFav(f)) return false;
      return true;
    });
    if (text) {
      var words = norm(text).split(" ").filter(Boolean);
      list = list.filter(function (f) { var hay = f.hay + " " + (f.hayEn || ""); return words.every(function (w) { return hay.indexOf(w) !== -1; }); });
    }
    if (sort === "az") list = list.slice().sort(function (a, b) { return a.title.localeCompare(b.title, LANG); });
    if (sort === "photo") list = list.slice().sort(function (a, b) { return (b.cover ? 1 : 0) - (a.cover ? 1 : 0); });
    var title = favOnly ? T("Избранное", "Favorites") : text ? T("Поиск: «" + text + "»", "Search: “" + text + "”") : line ? line.title : brand ? brand.title : levels.length === 1 ? T(LEVELS[levels[0]][0] + " крепость", LEVELS[levels[0]][0] + " strength") : T("Весь каталог", "Full catalog");
    var cr = [[T("Главная", "Home"), "#/"]];
    if (brand) cr.push([brand.title, "#/brand/" + brand.id]);
    if (line && brand.lines.length > 1) cr.push([line.title, ""]);
    if (!brand) cr.push([title, ""]);
    var html = crumbs(cr) + "<h1>" + esc(title) + "</h1>";
    if (line && line.str) html += '<div class="sub">' + T("Крепость линейки: ", "Line strength: ") + esc(line.str) + "</div>";
    if (line && line.strengthNote) html += '<div class="sub">' + esc(lineNoteText(line)) + "</div>";
    if (line && line.fedotov) html += '<div class="sub fedotov">' + esc(fedotovText(line)) + "</div>";
    if (brand && brand.lines.length > 1) {
      html += '<div class="chips" style="margin:8px 0">' +
        '<a class="chip' + (!lineIds.length ? " on" : "") + '" href="#/brand/' + brand.id + '">' + T("Все линейки", "All lines") + '</a>' +
        brand.lines.map(function (l) { return '<a class="chip' + (lineIds.indexOf(l.id) !== -1 ? " on" : "") + '" href="#/line/' + l.id + '">' + esc(l.title) + " · " + l.flavors.length + "</a>"; }).join("") + "</div>";
    }
    var active = (sizes.length ? 1 : 0) + (levels.length ? 1 : 0) + (sort ? 1 : 0) + (!brand && brands.length ? 1 : 0) + (lineIds.length && !line ? 1 : 0) + (notes.length ? 1 : 0);
    if (lineIds.length > 1) active = (sizes.length ? 1 : 0) + (levels.length ? 1 : 0) + (sort ? 1 : 0) + (!brand && brands.length ? 1 : 0) + 1 + (notes.length ? 1 : 0);
    html += '<div class="toolbar"><button class="chip" id="filters">⚙︎ ' + T("Фильтры", "Filters") + (active ? " · " + active : "") + "</button>" +
      '<span class="count">' + list.length + " " + plural(list.length) + "</span></div>";
    if (!list.length) {
      html += '<div class="empty">' + (favOnly ? T("В избранном пока пусто. Нажмите ♡ на карточке вкуса.", "No favorites yet. Tap ♡ on a flavor card.") : T("Ничего не нашлось. Попробуйте другой запрос или сбросьте фильтры.", "Nothing found. Try another search or reset the filters.")) + "</div>";
    } else {
      html += '<div class="grid">' + list.slice(0, S.shown).map(card).join("") + "</div>";
      if (list.length > S.shown) html += '<button class="more" id="more">' + T("Показать ещё ", "Show more: ") + Math.min(PAGE, list.length - S.shown) + "</button>";
    }
    view.innerHTML = html;
    var moreBtn = document.getElementById("more");
    if (moreBtn) moreBtn.onclick = function () { S.shown += PAGE; var y = window.scrollY; listing(q); window.scrollTo(0, y); };
    document.getElementById("filters").onclick = function () { filterSheet(q, brand, lineIds); };
    cartMain();
  }
  function plural(n) { if (isEn()) return n === 1 ? "item" : "items"; var t = n % 100, l = n % 10; if (t > 10 && t < 15) return "позиций"; if (l === 1) return "позиция"; if (l > 1 && l < 5) return "позиции"; return "позиций"; }

  function filterSheet(q, brand, lineIds) {
    var sheet = document.getElementById("sheet");
    lineIds = lineIds || [];
    var pool = S.flavors.filter(function (f) { return !brand || f.brand === brand; });
    var sizes = [];
    pool.forEach(function (f) { f.sizes.forEach(function (s) { if (grams(s) && sizes.indexOf(s) === -1) sizes.push(s); }); });
    sizes.sort(function (a, b) { return grams(a) - grams(b); });
    var noteKeys = [];
    pool.forEach(function (f) { flavorNotes(f).forEach(function (n) { if (noteKeys.indexOf(n) === -1) noteKeys.push(n); }); });
    noteKeys.sort(function (a, b) { return noteLabel(a).localeCompare(noteLabel(b), LANG); });
    var lineChoices = [];
    S.data.brands.forEach(function (b) {
      if (brand && b !== brand) return;
      if (b.lines.length > 1 || !brand) b.lines.forEach(function (l) { lineChoices.push(l); });
    });
    var cur = {
      size: multi(q, "size"), level: multi(q, "level"), note: multi(q, "note"),
      brands: brand ? [] : multi(q, "brands"), line: lineIds.slice(), sort: q.get("sort") || ""
    };
    var MULTI = { size: 1, level: 1, note: 1, brands: 1, line: 1 };
    function chip(group, value, label) {
      var on = MULTI[group] ? (value === "" ? !cur[group].length : cur[group].indexOf(value) !== -1) : cur[group] === value;
      return '<button type="button" class="chip' + (on ? " on" : "") + '" data-g="' + group + '" data-v="' + esc(value) + '">' + label + "</button>";
    }
    function draw() {
      var html = '<div class="panel"><h3>' + T("Фильтры", "Filters") + '</h3>';
      if (!brand) {
        html += '<div class="group"><p>' + T("Бренд", "Brand") + '</p><div class="chips">' + chip("brands", "", T("Все", "All")) +
          S.data.brands.map(function (b) { return chip("brands", b.id, esc(b.title)); }).join("") + "</div></div>";
      }
      if (lineChoices.length > 1) {
        html += '<div class="group"><p>' + T("Линейка", "Line") + '</p><div class="chips">' + chip("line", "", T("Все", "All")) +
          lineChoices.map(function (l) { return chip("line", l.id, esc((!brand && l.brand.lines.length > 1 ? l.brand.title + " · " : "") + l.title)); }).join("") + "</div></div>";
      }
      if (sizes.length) html += '<div class="group"><p>' + T("Граммовка", "Weight") + '</p><div class="chips">' + chip("size", "", T("Любая", "Any")) + sizes.map(function (s) { return chip("size", s, esc(sz(s))); }).join("") + "</div></div>";
      html += '<div class="group"><p>' + T("Крепость", "Strength") + '</p><div class="chips">' + chip("level", "", T("Любая", "Any")) + Object.keys(LEVELS).map(function (k) { return chip("level", k, LEVELS[k][0]); }).join("") + "</div></div>";
      if (noteKeys.length) {
        html += '<div class="group"><p>' + T("Вкусовые ноты", "Flavor notes") + '</p><div class="chips notes">' + chip("note", "", T("Любые", "Any")) +
          noteKeys.map(function (n) { return chip("note", n, esc(noteLabel(n))); }).join("") + "</div>" +
          '<div class="src">' + T("Ноты указаны производителем не для всех позиций.", "The manufacturer lists notes only for some items.") + "</div></div>";
      }
      html += '<div class="group"><p>' + T("Сортировка", "Sort") + '</p><div class="chips">' + chip("sort", "", T("Как у производителя", "Manufacturer order")) + chip("sort", "az", T("По алфавиту", "A to Z")) + chip("sort", "photo", T("Сначала с фото", "With photo first")) + "</div></div>";
      html += '<button class="btn" id="apply" style="width:100%">' + T("Показать", "Apply") + '</button>' +
        '<button class="more" id="reset" style="width:100%">' + T("Сбросить фильтры", "Reset filters") + '</button></div>';
      sheet.innerHTML = html;
    }
    draw();
    sheet.hidden = false;
    sheet.onclick = function (e) {
      if (e.target === sheet) { sheet.hidden = true; return; }
      var c = e.target.closest("[data-g]");
      if (c) {
        var g = c.dataset.g, v = c.dataset.v;
        if (MULTI[g]) {
          if (v === "") cur[g] = [];
          else { var i = cur[g].indexOf(v); if (i === -1) cur[g].push(v); else cur[g].splice(i, 1); }
          if (g === "brands") cur.line = cur.line.filter(function (id) { return !cur.brands.length || cur.brands.indexOf(S.lines[id].brand.id) !== -1; });
        } else cur[g] = v;
        haptic("light"); draw(); return;
      }
      if (e.target.id === "reset") {
        cur = { size: [], level: [], note: [], brands: [], line: brand ? [] : [], sort: "" };
        haptic("light"); draw(); return;
      }
      if (e.target.id === "apply") {
        var params = new URLSearchParams(q.toString());
        ["size", "level", "note", "brands", "line"].forEach(function (k) { if (cur[k].length) params.set(k, cur[k].join("|")); else params.delete(k); });
        if (cur.sort) params.set("sort", cur.sort); else params.delete("sort");
        if (brand) { params.set("brand", brand.id); params.delete("brands"); }
        S.shown = PAGE;
        sheet.hidden = true;
        go("#/catalog?" + params.toString());
      }
    };
  }

  // ---------- Карточка товара ----------
  function product(id, vi) {
    var f = S.byFlavor[id];
    if (!f) { view.innerHTML = '<div class="empty">' + T("Товар не найден.", "Product not found.") + '</div>'; hideMain(); return; }
    vi = Math.min(Math.max(vi || 0, 0), f.variants.length - 1);
    var v = f.variants[vi];
    var img = v.img || f.cover;
    var lv = LEVELS[f.level];
    var qty = product.qty && product.qty.id === v.id ? product.qty.n : 1;
    var cr = [[T("Главная", "Home"), "#/"], [f.brand.title, "#/brand/" + f.brand.id]];
    if (f.brand.lines.length > 1) cr.push([f.line.title, "#/line/" + f.line.id]);
    cr.push([f.title, ""]);
    var word = f.sizes.every(function (s) { return grams(s); }) ? T("Фасовка", "Size") : T("Вариант", "Option");
    var html = '<div class="product">' + crumbs(cr) +
      '<div class="pimg">' + imgTag(img, f, "l", true) +
      (lv ? '<span class="badge" style="background:' + lv[1] + '">' + lv[0] + "</span>" : "") +
      '<button class="fav" data-fav="' + f.id + '">' + (isFav(f) ? "♥" : "♡") + "</button></div>" +
      "<h1>" + esc(f.title) + "</h1>" + (f.alt ? '<div class="en">' + esc(f.alt) + "</div>" : "") +
      '<div class="box">';
    if (f.variants.length > 1) {
      html += '<div class="sub" style="margin:0 0 6px">' + word + '</div><div class="chips">' + f.variants.map(function (x, i) {
        return '<a class="chip' + (i === vi ? " on" : "") + '" href="#/p/' + f.id + "?v=" + i + '">' + esc(sz(x.size) || "·") + (S.cart[x.id] ? " ✓" : "") + "</a>";
      }).join("") + "</div><div style=\"height:12px\"></div>";
    }
    html += '<div class="price-big">' + priceLabel(v) + "</div>" +
      '<div class="stock">' + (v.inStock ? T("В наличии", "In stock") : T("Нет в наличии", "Out of stock")) + "</div>" +
      (v.inStock ? '<div style="display:flex;align-items:center;gap:12px;margin-top:10px"><div class="stepper"><button data-q="-1">−</button><span id="qty">' + qty + '</span><button data-q="1">+</button></div>' +
        (S.cart[v.id] ? '<span class="sub" style="margin:0">' + T("В корзине: ", "In cart: ") + S.cart[v.id] + "</span>" : "") + "</div>" : "") +
      "</div>";
    html += '<div class="box"><div class="row"><span>' + T("Бренд", "Brand") + '</span><span>' + esc(f.brand.title) + "</span></div>" +
      '<div class="row"><span>' + T("Линейка", "Line") + '</span><span>' + esc(f.line.title) + "</span></div>" +
      (f.str ? '<div class="row"><span>' + T("Крепость", "Strength") + '</span><span>' + esc(f.str) + "</span></div>" : "") +
      (!f.str && f.line.strengthNote ? '<div class="row"><span>' + T("Крепость линейки", "Line strength") + '</span><span>' + esc(f.line.strengthNote === "около средней" ? T("около средней", "around medium") : f.line.strengthNote) + T(" (производитель)", " (manufacturer)") + "</span></div>" : "") +
      (f.line.fedotov ? '<div class="row"><span>Fedotov Index</span><span>' + esc(fedotovText(f.line).replace("Fedotov Index: ", "")) + "</span></div>" : "") +
      (f.notes && f.notes.length ? '<div class="row"><span>' + T("Вкусовые ноты", "Flavor notes") + '</span><span>' + esc((isEn() && f.notesEn ? f.notesEn : f.notes).join(", ")) + "</span></div>" : "") +
      (v.size ? '<div class="row"><span>' + word + "</span><span>" + esc(sz(v.size)) + "</span></div>" : "") + "</div>";
    if (f.dtext) {
      html += '<div class="box"><div class="desc">' + esc(f.dtext) + "</div>" +
        (isEn() && f.dtext !== f.desc ? '<div class="src">' + "Translated from the manufacturer's Russian description." + "</div>" : "") +
        (f.descSource ? '<div class="src">' + T("Фото и описание: ", "Photo and description: ") + '<a href="#" data-link="' + esc(f.descSource) + '">' + esc(host(f.descSource)) + "</a></div>" : "") + "</div>";
    } else {
      html += '<div class="box note" style="margin-top:10px">' + T("У производителя нет описания этой позиции на официальном сайте. Подробности подскажет менеджер.", "The manufacturer has no description of this item on its official website. The manager can tell you more.") + '</div>';
    }
    var related = f.line.flavors.filter(function (x) { return x !== f; }).slice(0, 10);
    if (related.length) html += "<h2>" + T("Ещё из линейки", "More from this line") + "</h2><div class=\"hscroll\">" + related.map(card).join("") + "</div>";
    html += "</div>";
    view.innerHTML = html;
    function addNow() {
      var n = +document.getElementById("qty").textContent || 1;
      S.cart[v.id] = Math.min(99, (S.cart[v.id] || 0) + n);
      saveCart(); haptic("ok"); toast(T("Добавлено в корзину: " + n + " шт.", "Added to cart: " + n + " pcs"));
      product.qty = null;
      product(f.id, vi);
    }
    if (v.inStock) {
      view.querySelectorAll("[data-q]").forEach(function (b) {
        b.onclick = function () {
          var n = Math.min(99, Math.max(1, (+document.getElementById("qty").textContent || 1) + (+b.dataset.q)));
          document.getElementById("qty").textContent = n; product.qty = { id: v.id, n: n }; haptic("light");
          setMain(T("Добавить в корзину · " + n + " шт.", "Add to cart · " + n + " pcs"), addNow);
        };
      });
      setMain(T("Добавить в корзину · " + qty + " шт.", "Add to cart · " + qty + " pcs"), addNow);
    } else hideMain();
  }

  // ---------- Корзина ----------
  function cartLines() {
    return Object.keys(S.cart).map(function (id) { return { v: S.byVariant[id], id: id, n: S.cart[id] }; });
  }
  function cart() {
    var lines = cartLines();
    var html = crumbs([[T("Главная", "Home"), "#/"], [T("Корзина", "Cart"), ""]]) + "<h1>" + T("Корзина", "Cart") + "</h1>";
    if (!lines.length) {
      view.innerHTML = html + '<div class="empty">' + T("Корзина пуста.", "Your cart is empty.") + '<br><br><a class="btn" href="#/catalog">' + T("В каталог", "To catalog") + '</a></div>';
      hideMain(); return;
    }
    var bad = 0;
    lines.forEach(function (l) {
      if (!l.v) { bad++; html += '<div class="citem"><div class="info"><b>' + T("Позиция больше не продаётся", "This item is no longer sold") + '</b></div><button class="del" data-del="' + esc(l.id) + '">✕</button></div>'; return; }
      var f = l.v.flavor;
      html += '<div class="citem">' + (l.v.img || f.cover ? '<img class="thumb" loading="lazy" src="' + (l.v.img || f.cover).s + '" alt="">' : placeholder(f)) +
        '<a class="info" href="#/p/' + f.id + "?v=" + f.variants.indexOf(l.v) + '"><b>' + esc(f.title) + "</b><span>" + esc(lineLabel(f)) + (l.v.size ? " · " + esc(sz(l.v.size)) : "") + "</span><br><span>" + priceLabel(l.v) + "</span></a>" +
        '<div class="stepper"><button data-dec="' + l.id + '">−</button><span>' + l.n + '</span><button data-inc="' + l.id + '">+</button></div></div>';
    });
    var count = cartCount();
    html += '<div class="box"><div class="sum"><span>' + T("Товаров", "Items") + '</span><span>' + count + T(" шт.", " pcs") + "</span></div>" +
      '<div class="sum"><span>' + T("Итого", "Total") + '</span><span>' + T("подтвердит менеджер", "confirmed by the manager") + '</span></div>' +
      '<div class="note">' + T("Цены сейчас по запросу: менеджер назовёт сумму и способ оплаты при подтверждении. Оплата в приложении не списывается.", "Prices are on request: the manager will confirm the total and payment method. Nothing is charged in the app.") + '</div></div>' +
      '<button class="more share" id="share">🔗 ' + T("Поделиться корзиной", "Share cart") + '</button>' +
      '<button class="more" id="clear">' + T("Очистить корзину", "Clear cart") + '</button>';
    view.innerHTML = html;
    document.getElementById("clear").onclick = function () { S.cart = {}; saveCart(); haptic("medium"); cart(); };
    document.getElementById("share").onclick = shareSheet;
    if (bad) hideMain();
    else if (!inTg) setMain(T("Оформить в Telegram · " + count + " шт.", "Order in Telegram · " + count + " pcs"), function () { openLink(botLink(cartCode())); });
    else setMain(T("Оформить заявку · " + count + " шт.", "Checkout · " + count + " pcs"), function () { go("#/checkout"); });
  }

  // ---------- Оформление ----------
  function checkout() {
    var lines = cartLines().filter(function (l) { return l.v; });
    if (!lines.length) { go("#/cart"); return; }
    var draft = load("bs_form", {});
    var method = draft.method === "pickup" ? "pickup" : "delivery";
    var pay = PAYMENTS[draft.payment] ? draft.payment : "ask";
    function radio(name, value, label, cur) { return '<label class="opt"><input type="radio" name="' + name + '" value="' + value + '"' + (cur === value ? " checked" : "") + "><span>" + label + "</span></label>"; }
    var addrLabel = function (m) { return m === "pickup" ? T("Примечание к самовывозу", "Pickup note") : T("Адрес доставки", "Delivery address"); };
    var addrHint = function (m) { return m === "pickup" ? T("Необязательно", "Optional") : T("Улица, дом, отель или ориентир", "Street, building, hotel or landmark"); };
    var html = crumbs([[T("Корзина", "Cart"), "#/cart"], [T("Оформление", "Checkout"), ""]]) + "<h1>" + T("Оформление заявки", "Checkout") + "</h1>" +
      '<div class="sub">' + cartCount() + T(" шт. · ", " pcs · ") + esc(city()) + "</div>" +
      '<form id="form" novalidate>' +
      '<label class="f" for="fname">' + T("Имя", "Name") + '</label><input class="input" id="fname" name="name" maxlength="60" autocomplete="name" value="' + esc(draft.name || "") + '">' +
      '<label class="f" for="fphone">' + T("Телефон", "Phone") + '</label><input class="input" id="fphone" name="phone" maxlength="30" type="tel" autocomplete="tel" placeholder="+84 …" value="' + esc(draft.phone || "") + '">' +
      '<p class="f">' + T("Получение", "Delivery method") + '</p><div class="opts">' + radio("method", "delivery", METHODS.delivery, method) + radio("method", "pickup", METHODS.pickup, method) + "</div>" +
      '<label class="f" for="faddr" id="laddr">' + addrLabel(method) + '</label><textarea class="input" id="faddr" name="address" maxlength="300" placeholder="' + addrHint(method) + '">' + esc(draft.address || "") + "</textarea>" +
      '<label class="f" for="fwhen">' + T("Когда", "When") + '</label><input class="input" id="fwhen" name="when" maxlength="60" placeholder="' + T("Как можно скорее", "As soon as possible") + '" value="' + esc(draft.when || "") + '">' +
      '<p class="f">' + T("Оплата", "Payment") + '</p><div class="opts">' + Object.keys(PAYMENTS).map(function (k) { return radio("payment", k, PAYMENTS[k], pay); }).join("") + "</div>" +
      '<label class="f" for="fcomment">' + T("Комментарий", "Comment") + '</label><textarea class="input" id="fcomment" name="comment" maxlength="300" placeholder="' + T("Необязательно", "Optional") + '">' + esc(draft.comment || "") + "</textarea>" +
      '<label class="check"><input type="checkbox" id="fage"' + (S.age ? " checked" : "") + "><span>" + T("Мне есть 18 лет. Табачная продукция продаётся только совершеннолетним.", "I am 18 or older. Tobacco products are sold to adults only.") + "</span></label>" +
      "" + '<div class="err" id="err" hidden></div>' +
      '<div class="note">' + T("Оплата в приложении не списывается. Менеджер подтвердит сумму, время и способ оплаты.", "Nothing is charged in the app. The manager will confirm the total, time and payment method.") + '</div></form>';
    view.innerHTML = html;
    var form = document.getElementById("form");
    function val(name) { var el = form.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ""; }
    form.oninput = form.onchange = function () {
      var m = val("method");
      document.getElementById("laddr").textContent = addrLabel(m);
      form.address.placeholder = addrHint(m);
      save("bs_form", { name: form.name.value, phone: form.phone.value, address: form.address.value, when: form.when.value, comment: form.comment.value, method: m, payment: val("payment") });
    };
    setMain(T("Отправить заявку", "Send order"), submit);
  }
  function fail(text, withChat) {
    var e = document.getElementById("err");
    if (e) {
      e.textContent = text;
      if (withChat && inTg) { var b = document.createElement("button"); b.type = "button"; b.className = "more"; b.setAttribute("data-tg", "https://t.me/" + BOT + "?start=shop"); b.textContent = T("Открыть чат с ботом", "Open chat with the bot"); e.appendChild(b); }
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
    if (!form.name.value.trim()) return fail(T("Укажите имя.", "Please enter your name."));
    if (!form.phone.value.trim()) return fail(T("Укажите телефон.", "Please enter your phone number."));
    if (method === "delivery" && form.address.value.trim().length < 4) return fail(T("Укажите адрес доставки.", "Please enter the delivery address."));
    if (!age) return fail(T("Подтвердите, что вам есть 18 лет.", "Please confirm that you are 18 or older."));
    var items = cartLines().filter(function (l) { return l.v; }).map(function (l) { return [l.id, Math.min(99, l.n)]; });
    if (items.length > 50) return fail(T("В одной заявке не больше 50 позиций. Уберите лишнее и отправьте остальное отдельной заявкой.", "One order can have up to 50 items. Remove some and send the rest as a separate order."));
    var ref = newRef();
    var ctx = {
      ref: ref, name: cut(form.name.value, 60), phone: cut(form.phone.value, 30), address: cut(form.address.value, 300),
      when: cut(form.when.value || T("Как можно скорее", "As soon as possible"), 60), comment: cut(form.comment.value, 300), method: method, pay: pay, items: items,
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
    var o = { v: 1, a: 1, l: LANG, n: ctx.name, p: ctx.phone, d: ctx.address, w: ctx.when, c: ctx.comment, m: ctx.method === "pickup" ? "p" : "d", y: ctx.pay, r: ctx.ref, i: ctx.items };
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
    busyScreen("⏳", T("Отправляем заявку…", "Sending your order…"), T("Это занимает несколько секунд.", "This takes a few seconds."));
    var nonce = BSRelay.rand(16), cfg = null;
    var plain = JSON.stringify({ v: 1, init: tg.initData, k: nonce, o: compactOrder(ctx) });
    relayConfig().then(function (c) { cfg = c; return BSRelay.publish(c, plain); }).then(function () {
      busyScreen("📨", T("Заявка отправлена", "Order sent"), T("Ждём подтверждение от бота…", "Waiting for the bot to confirm…"));
      return BSRelay.waitAck(cfg, nonce, 30000);
    }, function () { return "fallback"; }).then(function (ack) {
      if (ack === "fallback") return viaChat(ctx);
      if (ack && ack.ok) return done(ack.number || "");
      if (ack && ack.ok === false) {
        forgetOrder(ctx.ref); S.cart = ctx.backup; saveCart(); if (ctx.spRaw) save("bs_sp", ctx.spRaw); submit.busy = false; mainProgress(false);
        go("#/checkout");
        return setTimeout(function () { fail(isEn() ? T("", "The order was not accepted. Check your details and send it again.") + (ack.error ? " (" + ack.error + ")" : "") : (ack.error || "Заявка не принята. Проверьте данные и отправьте ещё раз.")); }, 200);
      }
      busyScreen("✅", T("Заявка отправлена", "Order sent"), T("Бот передаст её менеджеру, подтверждение с номером BS-… придёт в чат с ботом. Если сообщения нет через несколько минут, напишите @kostinroma.", "The bot will pass it to the manager, and a confirmation with the number BS-… will arrive in the bot chat. If there is no message within a few minutes, write to @kostinroma."));
      submit.busy = false; mainProgress(false);
      if (inTg) setMain(T("Закрыть", "Close"), function () { tg.close(); });
    }).catch(function () { viaChat(ctx); });
  }
  function oneLine(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function chatText(ctx, withList) {
    // Подписи полей бот понимает на обоих языках (bot/webapp.py, _CHAT_LABELS).
    var L = [T("🛒 Заявка Beef Shisha · код ", "🛒 Beef Shisha order · code ") + ctx.ref,
      T("Имя: ", "Name: ") + oneLine(ctx.name), T("Телефон: ", "Phone: ") + oneLine(ctx.phone),
      T("Получение: ", "Delivery: ") + METHODS[ctx.method], T("Адрес: ", "Address: ") + oneLine(ctx.address),
      T("Когда: ", "When: ") + oneLine(ctx.when), T("Оплата: ", "Payment: ") + PAYMENTS[ctx.pay], T("Комментарий: ", "Comment: ") + oneLine(ctx.comment), T("18+: да", "18+: yes")];
    var pieces = 0;
    ctx.items.forEach(function (it) { pieces += it[1]; });
    L.push(T("Состав: " + ctx.items.length + " поз., " + pieces + " шт.", "Items: " + ctx.items.length + " positions, " + pieces + " pcs"));
    if (withList) ctx.items.forEach(function (it) { var v = S.byVariant[it[0]]; L.push("• " + (v ? itemTitle(v) : it[0]) + " × " + it[1]); });
    L.push("🔖 BS1 " + ctx.ref + (ctx.sp ? " sp=" + ctx.sp : "") + (isEn() ? " l=en" : "") + " " + ctx.items.map(function (it) { return it[0] + "*" + it[1]; }).join(" "));
    return L.join("\n");
  }
  function viaChat(ctx) {
    var text = chatText(ctx, true);
    if (text.length > 3500) text = chatText(ctx, false);
    if (text.length > 3900) {
      forgetOrder(ctx.ref); S.cart = ctx.backup; saveCart(); if (ctx.spRaw) save("bs_sp", ctx.spRaw);
      go("#/checkout");
      return setTimeout(function () { fail(T("Заявка слишком большая. Сократите комментарий или уберите часть позиций.", "The order is too large. Shorten the comment or remove some items.")); }, 200);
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
    view.innerHTML = '<div class="done"><div class="ok">💬</div><h1>' + T("Осталось нажать «Отправить»", "Just tap “Send”") + '</h1>' +
      '<p class="sub">' + T("Прямая отправка сейчас недоступна. Мы открыли чат с @" + BOT + ": заявка <b>" + esc(ref) + "</b> уже в поле ввода. Нажмите «Отправить», и бот передаст её менеджеру. В ответ придёт номер заявки BS-…", "Direct sending is unavailable right now. We opened the chat with @" + BOT + ": order <b>" + esc(ref) + "</b> is already in the input field. Tap “Send” and the bot will pass it to the manager. You will get the order number BS-… in reply.") + '</p>' +
      '<button class="btn" id="chatAgain" style="width:100%">' + T("Открыть чат ещё раз", "Open the chat again") + '</button>' +
      '<button class="more" id="chatCopy">' + T("Скопировать заявку", "Copy the order") + '</button>' +
      '<textarea class="input" id="chatText" rows="5" readonly>' + esc(text) + '</textarea>' +
      '<p class="sub">' + T("Если в чате вместо поля ввода кнопка START, нажмите её, затем вставьте скопированную заявку и отправьте.", "If the chat shows a START button instead of the input field, tap it, then paste the copied order and send it.") + '</p>' +
      '<a class="more" href="#/catalog" style="display:block;text-align:center">' + T("В каталог", "To catalog") + '</a></div>';
    document.getElementById("chatAgain").onclick = function () { openChat(url); };
    document.getElementById("chatCopy").onclick = function () { copyText(text, T("Заявка скопирована", "Order copied"), "chatText"); };
    if (inTg) setMain(T("Открыть чат ещё раз", "Open the chat again"), function () { openChat(url); }); else hideMain();
    mainProgress(false); submit.busy = false; haptic("ok");
  }
  function viaMenu() { try { return !!(inTg && tg.initDataUnsafe && tg.initDataUnsafe.query_id); } catch (e) { return false; } }
  function done(number) {
    submit.busy = false; mainProgress(false);
    view.innerHTML = '<div class="done"><div class="ok">✅</div><h1>' + T("Заявка " + esc(number) + " принята в работу", "Order " + esc(number) + " is being processed") + '</h1>' +
      '<p class="sub">' + T("Менеджер уже получил её. Он свяжется с вами, подтвердит сумму, время и способ оплаты. Подтверждение пришло и в чат с ботом.", "The manager has already received it and will contact you to confirm the total, time and payment method. A confirmation was also sent to the bot chat.") + '</p>' +
      '<a class="btn" href="#/catalog">' + T("Вернуться в каталог", "Back to catalog") + '</a></div>';
    if (inTg) setMain(T("Закрыть", "Close"), function () { tg.close(); }); else hideMain();
  }

  // ---------- 18+ ----------
  function setAge(v) {
    S.age = !!v; save("bs_age", S.age);
    var c = cloud(); if (c) { try { c.setItem("age", S.age ? "1" : ""); } catch (e) {} }
  }
  function ageScreen(denied) {
    document.getElementById("tabs").innerHTML = "";
    hideMain();
    view.innerHTML = '<div class="gate"><div class="langgate">' + '<button type="button" data-lang="ru" class="' + (isEn() ? "" : "on") + '">RU</button><button type="button" data-lang="en" class="' + (isEn() ? "on" : "") + '">EN</button></div><div class="ok">🔞</div>' +
      (denied
        ? "<h1>" + T("Магазин доступен только с 18 лет", "The shop is for adults 18+ only") + "</h1><p class=\"sub\">" + T("Табачная продукция продаётся только совершеннолетним.", "Tobacco products are sold to adults only.") + "</p>" +
          '<button class="more" data-age="yes">' + T("Мне есть 18, я ошибся", "I am 18+, my mistake") + '</button>'
        : "<h1>" + T("Вам уже есть 18 лет?", "Are you 18 or older?") + "</h1><p class=\"sub\">" + T("В магазине табачная продукция. Она продаётся только совершеннолетним.", "This shop sells tobacco products. They are sold to adults only.") + "</p>" +
          '<button class="btn" data-age="yes" style="width:100%">' + T("Да, мне есть 18", "Yes, I am 18+") + '</button><button class="more" data-age="no">' + T("Нет", "No") + '</button>') +
      "</div>";
  }

  // ---------- Мои заказы (хранятся у покупателя: в телефоне и в облаке Telegram) ----------
  function itemTitle(v) { var f = v.flavor; return f.brand.title + (f.brand.lines.length > 1 ? " · " + f.line.title : "") + " · " + f.title + (v.size ? " · " + sz(v.size) : ""); }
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
    try { return new Date(t).toLocaleString(isEn() ? "en-GB" : "ru-RU", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) + T(" (Нячанг)", " (Nha Trang)"); }
    catch (e) { return new Date(t).toLocaleString("ru-RU"); }
  }
  function ordersPage() {
    var html = crumbs([[T("Главная", "Home"), "#/"], [T("Мои заказы", "My orders"), ""]]) + "<h1>" + T("Мои заказы", "My orders") + "</h1>";
    if (!S.orders.length) {
      view.innerHTML = html + '<div class="empty">' + T("Заявок пока нет.", "No orders yet.") + '<br><br><a class="btn" href="#/catalog">' + T("В каталог", "To catalog") + '</a></div>';
      cartMain(); return;
    }
    html += '<p class="sub">' + T("Номер заявки (BS-…) бот присылает в чат сразу после отправки. Здесь заявка видна по коду из магазина.", "The bot sends the order number (BS-…) to the chat right after sending. Here orders are shown by their shop code.") + '</p>';
    S.orders.forEach(function (o) {
      var pieces = 0;
      var rows = o.i.map(function (it) {
        pieces += it[1];
        var v = S.byVariant[it[0]];
        return "<li>" + (v ? esc(itemTitle(v)) : T("Позиция больше не продаётся", "This item is no longer sold")) + " × <b>" + it[1] + "</b></li>";
      }).join("");
      html += '<div class="box order"><div class="sum"><b>' + T("Заявка · код ", "Order · code ") + esc(o.r) + '</b><span class="status">' + (o.p ? T("через чат с ботом", "via bot chat") : T("отправлена", "sent")) + '</span></div>' +
        '<div class="sub">' + esc(when(o.t)) + " · " + esc(METHODS[o.m] || METHODS.delivery) + " · " + esc(PAYMENTS[o.y] || PAYMENTS.ask) + "</div>" +
        "<ol>" + rows + "</ol>" +
        '<div class="sum"><span>' + o.i.length + T(" поз.", " items") + "</span><span>" + pieces + T(" шт.", " pcs") + "</span></div>" +
        '<button class="more" data-repeat="' + esc(o.r) + '">' + T("Повторить: положить в корзину", "Repeat: add to cart") + '</button></div>';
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
    toast(added ? T("Добавлено в корзину: " + added + " поз.", "Added to cart: " + added + " items") : T("Этих позиций уже нет в каталоге", "These items are no longer in the catalog"));
    if (added) go("#/cart");
  }

  // ---------- Контакты ----------
  function infoPage() {
    var shop = S.data.shop;
    var html = crumbs([[T("Главная", "Home"), "#/"], [T("Контакты", "Contacts"), ""]]) + "<h1>" + T("Контакты", "Contacts") + "</h1>" +
      '<div class="box"><div class="sum"><span>Telegram</span><a href="https://t.me/kostinroma" data-tg="https://t.me/kostinroma"><b>@kostinroma</b></a></div></div>' +
      '<button class="btn" data-tg="https://t.me/kostinroma" style="width:100%">✈️ ' + T("Написать @kostinroma", "Message @kostinroma") + '</button>' +
      '<div class="box"><b>' + T("Доставка", "Delivery") + '</b><p class="sub">' + T("Курьером по городу " + esc(city()) + ". Время и стоимость доставки менеджер подтвердит после заявки. Возможен самовывоз.", "By courier in " + esc(city()) + ". The manager will confirm delivery time and cost after your order. Pickup is possible.") + "</p>" +
      "<b>" + T("Оплата", "Payment") + "</b><p class=\"sub\">" + T("Наличными при получении или переводом. В приложении деньги не списываются: способ оплаты менеджер подтвердит вместе с заявкой.", "Cash on delivery or bank transfer. Nothing is charged in the app: the manager will confirm the payment method with your order.") + "</p>" +
      "<b>" + T("Как оформить", "How to order") + "</b><p class=\"sub\">" + T("Соберите корзину и отправьте заявку из магазина, открытого кнопкой «🛍 Магазин» в чате с ботом @" + esc(shop.bot) + ".", "Build your cart and send the order from the shop opened with the “🛍 Shop” button in the chat with @" + esc(shop.bot) + ".") + "</p></div>" +
      '<p class="note">' + T("Табачная продукция только для лиц старше 18 лет. Фото и описания взяты с официальных сайтов производителей.", "Tobacco products are for adults 18+ only. Photos and descriptions come from the manufacturers' official websites.") + '</p>';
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
    if (!code) { toast(T("Не получилось собрать ссылку", "Could not build the link")); return; }
    var fits = ("c_" + code).length <= 64;
    var fallback = fits ? botLink(code) : pagesLink(code);
    var items = cartLines().filter(function (l) { return l.v; }).map(function (l) { return [l.id, Math.min(99, l.n)]; });
    var sheet = document.getElementById("sheet");
    sheet.innerHTML = '<div class="panel"><h3>' + T("Поделиться корзиной", "Share cart") + '</h3><p class="sub">' + T("Готовим страницу вашей корзины…", "Preparing your cart page…") + '</p></div>';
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
    var text = T("Моя корзина в Beef Shisha: " + cartCount() + " шт. Откройте ссылку: " + (page ? "там фото и кнопка «Заказать»." : "корзина подставится в магазин."), "My Beef Shisha cart: " + cartCount() + " pcs. Open the link: " + (page ? "it has photos and an “Order” button." : "the cart will load in the shop."));
    sheet.innerHTML = '<div class="panel"><h3>' + T("Поделиться корзиной", "Share cart") + '</h3><p class="sub">' +
      (page ? T("Это страница вашей корзины с фото. Получатель нажмёт кнопку и сразу попадёт в магазин с этой корзиной. Страница удалится сама после доставки или отмены заказа.", "This is your cart page with photos. The recipient taps the button and opens the shop with this cart. The page deletes itself after the order is delivered or cancelled.")
        : fits ? T("Ссылка откроет бота @" + BOT + ", а магазин сразу покажет эту корзину.", "The link opens @" + BOT + " and the shop shows this cart right away.")
        : T("Корзина большая для ссылки на бота (до 20 позиций): ссылка откроет её на сайте магазина, оттуда можно перейти в бота.", "The cart is too big for a bot link (up to 20 items): the link opens it on the shop website, and from there you can go to the bot.")) +
      '</p><input class="input" id="shareLink" readonly value="' + esc(link) + '">' +
      '<button class="btn" id="shareTg" style="width:100%;margin-top:10px">' + T("Отправить в Telegram", "Send in Telegram") + '</button>' +
      '<button class="more" id="shareCopy">' + T("Скопировать ссылку", "Copy link") + '</button></div>';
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
    function ok() { toast(okMsg || T("Ссылка скопирована", "Link copied")); haptic("ok"); }
    function manual() {
      var el = document.getElementById(elId || "shareLink");
      if (el) { el.focus(); el.select(); try { if (document.execCommand("copy")) return ok(); } catch (e) {} }
      toast(T("Выделите текст и скопируйте", "Select the text and copy it"));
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
    if (!items) { toast(T("Ссылка на корзину устарела", "This cart link has expired")); return; }
    S.pendingCart = items;
  }
  function applyShared(items) {
    var ids = Object.keys(items), pieces = 0;
    ids.forEach(function (id) { pieces += items[id]; });
    if (!cartCount()) { S.cart = items; saveCart(); toast(T("Корзина из ссылки загружена", "Cart loaded from the link")); go("#/cart"); return; }
    var sheet = document.getElementById("sheet");
    sheet.innerHTML = '<div class="panel"><h3>' + T("Корзина по ссылке", "Cart from a link") + '</h3><p class="sub">' + T(ids.length + " поз., " + pieces + " шт. В вашей корзине уже " + cartCount() + " шт.", ids.length + " items, " + pieces + " pcs. Your cart already has " + cartCount() + " pcs.") + "</p>" +
      '<button class="btn" data-sc="replace" style="width:100%">' + T("Заменить мою корзину", "Replace my cart") + '</button>' +
      '<button class="more" data-sc="merge">' + T("Добавить к моей", "Add to mine") + '</button><button class="more" data-sc="keep">' + T("Оставить мою", "Keep mine") + '</button></div>';
    sheet.hidden = false;
    sheet.onclick = function (e) {
      var b = e.target.closest("[data-sc]");
      if (!b && e.target !== sheet) return;
      var how = b ? b.dataset.sc : "keep";
      if (how === "replace") S.cart = items;
      if (how === "merge") ids.forEach(function (id) { S.cart[id] = Math.min(99, (S.cart[id] || 0) + items[id]); });
      if (how !== "keep") { saveCart(); toast(T("Корзина обновлена", "Cart updated")); }
      sheet.hidden = true;
      go("#/cart");
    };
  }

  // ---------- События ----------
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-add],[data-fav],[data-inc],[data-dec],[data-del],[data-link],[data-tg],[data-age],[data-repeat],[data-lang]");
    if (!t) return;
    e.preventDefault();
    if (t.dataset.lang) { setLang(t.dataset.lang); return; }
    if (t.dataset.add) { var id = t.dataset.add; S.cart[id] = Math.min(99, (S.cart[id] || 0) + 1); saveCart(); haptic("ok"); toast(T("Добавлено в корзину", "Added to cart")); t.textContent = T("✓ В корзине", "✓ In cart"); t.classList.add("in"); cartMain(); }
    else if (t.dataset.fav) { var fid = t.dataset.fav, i = S.fav.indexOf(fid); if (i === -1) { S.fav.unshift(fid); toast(T("Добавлено в избранное", "Added to favorites")); } else { S.fav.splice(i, 1); toast(T("Убрано из избранного", "Removed from favorites")); } save("bs_fav", S.fav); badges(); haptic("light"); t.textContent = i === -1 ? "♥" : "♡"; }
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
  staticTexts();
  if (isEn()) loadEn();
  fetch("data/catalog.json").then(function (r) { return r.json(); }).then(function (data) {
    return new Promise(function (resolve) { pullCloud(function () { resolve(data); }); });
  }).then(function (data) {
    return (isEn() ? loadEn() : Promise.resolve()).then(function () { return data; });
  }).then(function (data) {
    index(data);
    localize();
    Object.keys(S.cart).forEach(function (id) { if (!S.byVariant[id]) delete S.cart[id]; });
    S.fav = S.fav.filter(function (id) { return S.byFlavor[id]; });
    incomingCart();
    badges();
    render();
  }).catch(function () { view.innerHTML = '<div class="empty">' + T("Не удалось загрузить каталог. Закройте и откройте магазин ещё раз.", "Could not load the catalog. Close the shop and open it again.") + '</div>'; });
})();

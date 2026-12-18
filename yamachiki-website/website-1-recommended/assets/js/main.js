/**
 * YamaChiki — site behaviour (vanilla JS, no dependencies)
 *  1. Config → links, partners, contact cards, images, socials
 *  2. English / Arabic switching (lang + dir, localStorage, no reload)
 *  3. Header state, active section, mobile menu
 *  4. Reveal-on-scroll, sticky mobile CTA
 */
(function () {
  "use strict";

  var CFG = window.YC_CONFIG || {};
  var T = window.YC_TRANSLATIONS || { en: {}, ar: {} };
  var root = document.documentElement;
  var STORAGE_KEY = "yc-lang";
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var lang = "en";

  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  function t(key) {
    var dict = T[lang] || {};
    var v = dict[key] != null ? dict[key] : (T.en[key] != null ? T.en[key] : "");
    return String(v).replace("{year}", new Date().getFullYear());
  }

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function icon(id, cls) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", cls || "icon");
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#" + id);
    svg.appendChild(use);
    return svg;
  }
  function isUrl(u) { return typeof u === "string" && /^https?:\/\//i.test(u); }

  /* ------------------------------------------------------------------
     1. CONFIG
     ------------------------------------------------------------------ */
  var orderUrl = isUrl(CFG.deliverooUrl) ? CFG.deliverooUrl : (CFG.deliveryFallbackUrl || "https://deliveroo.ae/");

  function applyOrderLinks() {
    $$("[data-order-link]").forEach(function (a) { a.href = orderUrl; });
  }

  function applyImages() {
    var imgs = CFG.images || {};
    $$("[data-config-img]").forEach(function (img) {
      var key = img.getAttribute("data-config-img");
      var base = imgs[key];
      if (!base) return;
      var widths = img.getAttribute("data-widths");
      if (widths) {
        var list = widths.split(",");
        var expected = img.getAttribute("srcset") || "";
        if (expected.indexOf(base + "-") === -1) { // only rewrite if the path was changed in config
          img.srcset = list.map(function (w) { return base + "-" + w + ".webp " + w + "w"; }).join(", ");
          img.src = base + "-" + list[Math.min(1, list.length - 1)] + ".webp";
        }
      } else if (img.getAttribute("src") !== base) {
        img.src = base;
      }
    });
  }

  function renderPartners() {
    var wrap = $("#partners");
    var footerList = $("#footerPartners");
    var partners = CFG.partners || [];
    if (!wrap || !partners.length) return;
    wrap.innerHTML = "";
    footerList.innerHTML = "";

    partners.forEach(function (p) {
      var url = p.url || (p.id === "deliveroo" ? orderUrl : "");
      var live = p.available && isUrl(url);
      var nameNode = p.logo
        ? el("img", { class: "partner-logo", src: p.logo, alt: p.name, loading: "lazy", height: "32" })
        : el("span", { class: "partner-name", text: p.name, lang: "en" });

      var card;
      if (p.primary) {
        card = el(live ? "a" : "div", { class: "partner partner-primary" }, [
          el("span", { class: "partner-status" }, [el("span", { class: "dot" }), el("span", { "data-i18n": "delivery.primary" })]),
          nameNode,
          live ? el("span", { class: "btn btn-gold" }, [el("span", { "data-i18n": "delivery.order" }), icon("i-arrow", "icon icon-flip")]) : null
        ]);
      } else if (live) {
        card = el("a", { class: "partner" }, [
          nameNode,
          el("span", { class: "partner-status" }, [el("span", { class: "dot" }), el("span", { "data-i18n": "delivery.now" })])
        ]);
      } else {
        card = el("div", { class: "partner is-soon" }, [nameNode, el("span", { class: "partner-pill", "data-i18n": "delivery.soon" })]);
      }
      if (live) {
        card.href = url; card.target = "_blank"; card.rel = "noopener";
        if (p.id === "deliveroo") card.setAttribute("data-order-link", "");
      }
      wrap.appendChild(card);

      var li = el("li");
      if (live) {
        li.appendChild(el("a", { href: url, target: "_blank", rel: "noopener", text: p.name, lang: "en" }));
      } else {
        li.appendChild(el("span", {}, [el("span", { text: p.name, lang: "en" }), el("span", { class: "footer-soon", "data-i18n": "delivery.soon" })]));
      }
      footerList.appendChild(li);
    });
  }

  // UAE numbers (971 + 9 digits) are shown as "+971 56 897 3788"; others as "+<digits>"
  function formatPhone(d) {
    var m = /^971(\d{2})(\d{3})(\d{4})$/.exec(d);
    return m ? "+971 " + m[1] + " " + m[2] + " " + m[3] : "+" + d;
  }

  function renderContact() {
    var wrap = $("#contactCards");
    if (!wrap) return;
    var c = CFG.contact || {};
    var email = (c.email || "").trim();
    var wa = String(c.whatsapp || "").replace(/[^\d]/g, "");
    wrap.innerHTML = "";

    // Email card
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      wrap.appendChild(el("a", { class: "contact-card", href: "mailto:" + email }, [
        icon("i-mail", "contact-icon"),
        el("span", { class: "contact-label", "data-i18n": "contact.email" }),
        el("span", { class: "contact-value", dir: "ltr", text: email })
      ]));
    } else {
      wrap.appendChild(pendingCard("i-mail", "contact.email"));
    }

    // WhatsApp card
    if (wa.length >= 8) {
      var msg = c.whatsappMessage ? "?text=" + encodeURIComponent(c.whatsappMessage) : "";
      wrap.appendChild(el("a", { class: "contact-card", href: "https://wa.me/" + wa + msg, target: "_blank", rel: "noopener" }, [
        icon("i-chat", "contact-icon"),
        el("span", { class: "contact-label", "data-i18n": "contact.whatsapp" }),
        el("span", { class: "contact-value", dir: "ltr", text: formatPhone(wa) }),
        el("span", { class: "contact-sub", "data-i18n": "contact.whatsappSub" })
      ]));
    } else {
      wrap.appendChild(pendingCard("i-chat", "contact.whatsapp"));
    }
  }
  function pendingCard(ic, labelKey) {
    return el("div", { class: "contact-card is-pending" }, [
      icon(ic, "contact-icon"),
      el("span", { class: "contact-label", "data-i18n": labelKey }),
      el("span", { class: "contact-value", "data-i18n": "contact.pending" })
    ]);
  }

  function renderSocial() {
    var s = CFG.social || {};
    var box = $("#footerSocial");
    if (!box) return;
    var list = $(".social-list", box);
    var names = { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", x: "X" };
    var any = false;
    Object.keys(names).forEach(function (k) {
      if (!isUrl(s[k])) return;
      any = true;
      list.appendChild(el("li", {}, [el("a", { href: s[k], target: "_blank", rel: "noopener", "aria-label": names[k] }, [icon("i-" + k, "")])]));
    });
    box.hidden = !any;
  }

  /* ------------------------------------------------------------------
     2. LANGUAGE
     ------------------------------------------------------------------ */
  function applyLang(next, opts) {
    lang = next === "ar" ? "ar" : "en";
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";

    $$("[data-i18n]").forEach(function (n) {
      var v = t(n.getAttribute("data-i18n"));
      if (v) n.textContent = v;
    });
    $$("[data-i18n-attr]").forEach(function (n) {
      n.getAttribute("data-i18n-attr").split(";").forEach(function (pair) {
        var p = pair.split(":");
        if (p.length === 2) { var v = t(p[1].trim()); if (v) n.setAttribute(p[0].trim(), v); }
      });
    });

    // Language toggle shows the *other* language in its own script
    $$("[data-lang-toggle] .lang-btn-text").forEach(function (n) { n.setAttribute("lang", lang === "ar" ? "en" : "ar"); });
    $$("[data-set-lang]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-set-lang") === lang)); });

    document.title = t("meta.title");
    var md = $('meta[name="description"]'); if (md) md.setAttribute("content", t("meta.description"));
    var ogl = $('meta[property="og:locale"]'); if (ogl) ogl.setAttribute("content", lang === "ar" ? "ar_AE" : "en_AE");

    // Menu toggle label depends on state
    var mt = $(".menu-toggle");
    if (mt) mt.setAttribute("aria-label", t(mt.getAttribute("aria-expanded") === "true" ? "a11y.menuClose" : "a11y.menuOpen"));

    if (!opts || opts.persist !== false) { try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) {} }
  }

  function switchLang(next) {
    if (next === lang) return;
    if (reduceMotion) { applyLang(next); return; }
    root.classList.add("is-switching");
    setTimeout(function () {
      applyLang(next);
      requestAnimationFrame(function () { root.classList.remove("is-switching"); });
    }, 180);
  }

  function initialLang() {
    var q = null;
    try { q = new URLSearchParams(location.search).get("lang"); } catch (e) {}
    if (q === "ar" || q === "en") return q;
    try { var s = localStorage.getItem(STORAGE_KEY); if (s === "ar" || s === "en") return s; } catch (e) {}
    return "en";
  }

  /* ------------------------------------------------------------------
     3. HEADER, NAV, MENU
     ------------------------------------------------------------------ */
  var header = $("#siteHeader");
  var nav = $("#primaryNav");
  var toggle = $(".menu-toggle");

  function onScrollHeader() {
    header.classList.toggle("is-scrolled", window.scrollY > 24);
  }

  function setMenu(open) {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", t(open ? "a11y.menuClose" : "a11y.menuOpen"));
    document.body.classList.toggle("menu-open", open);
    if (open) { header.classList.add("is-scrolled"); var first = $(".nav-link", nav); if (first) first.focus(); }
    else onScrollHeader();
  }

  function initMenu() {
    toggle.addEventListener("click", function () { setMenu(toggle.getAttribute("aria-expanded") !== "true"); });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) { setMenu(false); toggle.focus(); }
      // keep focus inside the open mobile menu
      if (e.key === "Tab" && nav.classList.contains("is-open")) {
        var f = [toggle].concat($$("a, button", nav));
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });
    window.matchMedia("(min-width: 1024px)").addEventListener("change", function (m) { if (m.matches) setMenu(false); });
  }

  function initActiveSection() {
    if (!("IntersectionObserver" in window)) return;
    var links = $$("[data-nav]");
    var current = "home";
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) current = en.target.getAttribute("data-section");
      });
      links.forEach(function (l) {
        var on = l.getAttribute("data-nav") === current;
        l.classList.toggle("is-active", on);
        if (on) l.setAttribute("aria-current", "location"); else l.removeAttribute("aria-current");
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    $$("[data-section]").forEach(function (s) { io.observe(s); });
  }

  /* ------------------------------------------------------------------
     4. REVEAL + STICKY CTA
     ------------------------------------------------------------------ */
  function initReveal() {
    var items = $$("[data-reveal]");
    if (reduceMotion || !("IntersectionObserver" in window)) {
      items.forEach(function (n) { n.classList.add("is-visible"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("is-visible"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    items.forEach(function (n) { io.observe(n); });
  }

  function initSticky() {
    var bar = $("#stickyCta");
    var heroCtas = $("#heroCtas");
    var footer = $("#siteFooter");
    if (!bar || !("IntersectionObserver" in window)) return;
    var pastHero = false, footerVisible = false, scrollingDown = false;
    var link = $("a", bar);
    function update() {
      // Slim floating button: hidden while scrolling down so it never sits over what is being read,
      // shown again as soon as the visitor scrolls up.
      var show = pastHero && !footerVisible && !scrollingDown;
      bar.classList.toggle("is-visible", show);
      bar.setAttribute("aria-hidden", String(!show));
      link.tabIndex = show ? 0 : -1;
      document.body.classList.toggle("has-sticky", show);
    }
    // Show only once the hero buttons have scrolled *above* the viewport
    new IntersectionObserver(function (e) { pastHero = !e[0].isIntersecting && e[0].boundingClientRect.top < 0; update(); }).observe(heroCtas);
    new IntersectionObserver(function (e) { footerVisible = e[0].isIntersecting; update(); }).observe(footer);
    var lastY = window.pageYOffset, ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        var y = window.pageYOffset, dy = y - lastY;
        if (Math.abs(dy) > 6) {
          var down = dy > 0;
          lastY = y;
          if (down !== scrollingDown) { scrollingDown = down; update(); }
        }
        ticking = false;
      });
    }, { passive: true });
  }

  /* ------------------------------------------------------------------
     INIT
     ------------------------------------------------------------------ */
  applyOrderLinks();
  applyImages();
  renderPartners();
  renderContact();
  renderSocial();
  applyOrderLinks(); // partners may add new order links
  applyLang(initialLang(), { persist: false });

  $$("[data-lang-toggle]").forEach(function (b) {
    b.addEventListener("click", function () { switchLang(lang === "ar" ? "en" : "ar"); });
  });
  $$("[data-set-lang]").forEach(function (b) {
    b.addEventListener("click", function () { switchLang(b.getAttribute("data-set-lang")); });
  });

  onScrollHeader();
  window.addEventListener("scroll", onScrollHeader, { passive: true });
  initMenu();
  initActiveSection();
  initReveal();
  initSticky();
})();

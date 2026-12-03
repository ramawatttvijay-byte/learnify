/* Learnify v4 motion layer
   1. 3D course orbit in the hero (real course cards, depth-faded, slows on hover, follows the mouse)
   2. Cinematic sticky hero: the page slides up over it while it blurs, shrinks and dims
   3. Smooth inertial wheel scrolling (desktop mouse / trackpad only)
   4. Scroll reveals: word-by-word headings, staggered cards with blur-in
   5. Card spotlight + 3D tilt, magnetic buttons, scroll progress bar
   Everything switches off for prefers-reduced-motion. */
(function () {
  'use strict';
  var RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  var root = document.documentElement;
  var onHome = function () { var h = document.querySelector('.ah'); return h && !h.closest('[hidden]') && !h.hidden; };

  /* ---------- 1. hero course bento: mask reveal, gentle float, spotlight cycle ---------- */
  var deck = document.getElementById('v5deck'), dSig = '', dCards = [], dIdx = 0, dTimer = 0, dHover = false;
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function list() { try { return window.LF && LF.visible ? LF.visible() : []; } catch (e) { return []; } }
  function spot(i) {
    dIdx = (i + dCards.length) % dCards.length;
    dCards.forEach(function (c, k) { c.classList.toggle('on', k === dIdx); });
    deck.classList.add('has-on');
    if (deck.scrollWidth > deck.clientWidth + 4 && !dTouch) {
      var c = dCards[dIdx];
      dAuto = true; deck.scrollTo({ left: c.offsetLeft - dCards[0].offsetLeft, behavior: RM ? 'auto' : 'smooth' });
      clearTimeout(dAutoT); dAutoT = setTimeout(function () { dAuto = false; }, 700);
    }
  }
  var dTouch = false, dTouchT = 0, dAuto = false, dAutoT = 0, dSc = 0;
  function nearest() {
    var best = 0, bd = 1e9;
    dCards.forEach(function (c, k) { var d = Math.abs(c.offsetLeft - dCards[0].offsetLeft - deck.scrollLeft); if (d < bd) { bd = d; best = k; } });
    return best;
  }
  function cycle() { clearInterval(dTimer); if (RM) return; dTimer = setInterval(function () { if (!dHover && !document.hidden && deck.offsetParent) spot(dIdx + 1); }, 2800); }
  function buildDeck() {
    if (!deck) return;
    var l = list().slice(0, 4); if (!l.length) return;
    var sg = l.map(function (c) { return c.s + c.t + c.status; }).join('|'); if (sg === dSig) return; dSig = sg;
    deck.innerHTML = l.map(function (c, i) {
      var img = ''; try { img = LF.thumbOf ? LF.thumbOf(c) : (c.img || ''); } catch (e) { img = c.img || ''; }
      var live = c.status === 'live';
      return '<a class="v5c v5c' + i + '" href="#course-' + esc(c.s) + '" style="--d:' + (i * 0.14 + 0.3).toFixed(2) + 's;--f:' + (-i * 1.7).toFixed(1) + 's">' +
        '<span class="v5in"><span class="v5img">' + (img ? '<img src="' + esc(img) + '" alt="" decoding="async">' : '') + '</span>' +
        '<span class="v5sh"></span><span class="v5chip' + (live ? ' on' : '') + '"><i></i>' + (live ? 'Live now' : 'Coming soon') + '</span>' +
        '<span class="v5tx"><em>' + esc(c.cat) + '</em><b>' + esc(c.t) + '</b></span>' +
        '<span class="v5go" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg></span></span></a>';
    }).join('');
    dCards = [].slice.call(deck.querySelectorAll('.v5c'));
    dCards.forEach(function (c, k) {
      c.addEventListener('mouseenter', function () { dHover = true; spot(k); });
      c.addEventListener('mouseleave', function () { dHover = false; c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); });
      if (FINE && !RM) c.addEventListener('pointermove', function (e) {
        var r = c.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        c.style.setProperty('--ry', ((px - 0.5) * 10).toFixed(2) + 'deg'); c.style.setProperty('--rx', ((0.5 - py) * 10).toFixed(2) + 'deg');
        c.style.setProperty('--mx', (px * 100).toFixed(1) + '%'); c.style.setProperty('--my', (py * 100).toFixed(1) + '%');
      });
    });
    if (!RM) setTimeout(function () { spot(0); cycle(); }, 1500);
  }
  if (deck) {
    deck.addEventListener('touchstart', function () { dTouch = true; clearTimeout(dTouchT); }, { passive: true });
    deck.addEventListener('touchend', function () { clearTimeout(dTouchT); dTouchT = setTimeout(function () { dTouch = false; }, 5000); }, { passive: true });
    deck.addEventListener('scroll', function () {
      if (dAuto) return; clearTimeout(dSc);
      dSc = setTimeout(function () { var k = nearest(); dIdx = k; dCards.forEach(function (c, j) { c.classList.toggle('on', j === k); }); }, 120);
    }, { passive: true });
    buildDeck();
    var grid = document.getElementById('homeGrid');
    if (grid && 'MutationObserver' in window) new MutationObserver(buildDeck).observe(grid, { childList: true });
  }

  /* ---------- 1b. hero: "success." types and erases on a loop ---------- */
  (function () {
    var el = document.getElementById('v6tw'); if (!el || RM) return;
    var A = el.querySelector('.twa'), B = el.querySelector('.twb'), W = 'success.', n = W.length;
    function set(k) { A.textContent = W.slice(0, k); B.textContent = W.slice(k); }
    function idle() { return !el.offsetParent || document.hidden; }
    function erase() { if (idle()) return setTimeout(erase, 1000); if (n > 0) { set(--n); setTimeout(erase, 55); } else setTimeout(type, 450); }
    function type() { if (n < W.length) { set(++n); setTimeout(type, 120); } else setTimeout(erase, 2400); }
    setTimeout(erase, 3000);
  })();

  /* ---------- 2. cinematic sticky hero ---------- */
  var hero = document.querySelector('.ahero.v3h');
  var wide = matchMedia('(min-width: 901px)');
  function cineOn() { return hero && !RM && wide.matches; }
  function setCine() { root.classList.toggle('v4cine', !!cineOn()); }
  setCine(); if (wide.addEventListener) wide.addEventListener('change', setCine);
  var hTick = false;
  function heroFx() {
    hTick = false;
    if (!cineOn() || !onHome()) return;
    var h = hero.offsetHeight || innerHeight, p = Math.max(0, Math.min(1, scrollY / h));
    hero.style.setProperty('--hs', p.toFixed(4));
    hero.classList.toggle('v4gone', p >= 1);
  }
  addEventListener('scroll', function () { if (!hTick) { hTick = true; requestAnimationFrame(heroFx); } }, { passive: true });
  heroFx();
  var sBtn = document.getElementById('v4scroll');
  if (sBtn) sBtn.addEventListener('click', function () { var t = document.getElementById('why'); if (t) go(t.getBoundingClientRect().top + scrollY - 80); });

  /* ---------- 3. smooth wheel scroll ---------- */
  var tgt = scrollY, pos = scrollY, act = false, lt = 0;
  function maxY() { return Math.max(0, root.scrollHeight - innerHeight); }
  function step(t) {
    var dt = lt ? Math.min(50, t - lt) : 16.7; lt = t;
    var f = 1 - Math.pow(1 - 0.11, dt / 16.7);
    pos += (tgt - pos) * f;
    if (Math.abs(tgt - pos) < 0.4) { pos = tgt; act = false; }
    scrollTo(0, pos);
    if (act) requestAnimationFrame(step); else { lt = 0; root.classList.remove('v4ss'); }
  }
  function go(y) {
    if (RM || !FINE) { scrollTo({ top: y, behavior: RM ? 'auto' : 'smooth' }); return; }
    if (!act) { pos = scrollY; }
    tgt = Math.max(0, Math.min(y, maxY()));
    if (!act) { act = true; root.classList.add('v4ss'); requestAnimationFrame(step); }
  }
  function scrollable(el, dy) {
    for (; el && el !== document.body && el !== root; el = el.parentElement) {
      if (el.nodeType !== 1) continue;
      if (el.hasAttribute('data-lenis-prevent')) return true;
      var o = getComputedStyle(el).overflowY;
      if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
        if ((dy < 0 && el.scrollTop > 0) || (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true;
      }
    }
    return false;
  }
  if (!RM && FINE) {
    addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (document.querySelector('dialog[open]')) return;
      if (scrollable(e.target, e.deltaY)) return;
      e.preventDefault();
      var d = e.deltaY * (e.deltaMode === 1 ? 36 : e.deltaMode === 2 ? innerHeight : 1);
      go((act ? tgt : scrollY) + d);
    }, { passive: false });
    var stop = function () { act = false; tgt = pos = scrollY; root.classList.remove('v4ss'); };
    addEventListener('hashchange', stop);
    addEventListener('keydown', stop);
    addEventListener('mousedown', function (e) { if (e.clientX > root.clientWidth) stop(); });
  }

  /* ---------- 4. reveals ---------- */
  var io = !RM && 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('v4in'); io.unobserve(e.target); } });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }) : null;
  var APP = '.dash2, .adm, #admin, #dashboard, #watch, #course, #login, #packages';
  function splitWords(h) {
    if (h.dataset.sw) return; h.dataset.sw = 1;
    var i = 0, walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (t) {
      if (!t.nodeValue.trim()) return;
      var frag = document.createDocumentFragment();
      t.nodeValue.split(/(\s+)/).forEach(function (w) {
        if (!w) return;
        if (/^\s+$/.test(w)) { frag.appendChild(document.createTextNode(w)); return; }
        var o = document.createElement('span'), s = document.createElement('span');
        o.className = 'v4w'; s.textContent = w; s.style.setProperty('--wi', i++); o.appendChild(s); frag.appendChild(o);
      });
      t.parentNode.replaceChild(frag, t);
    });
    if (io) io.observe(h); else h.classList.add('v4in');
  }
  function arm() {
    if (!RM) document.querySelectorAll('.ahead h2, .asec.aend h2').forEach(splitWords);
    var sel = '.cg .cc, .feats3 > div, .v5who, .v6f, .fx7c, .v7team .mate, .s4list li, .afaq details, .faq details, .ar-c';
    document.querySelectorAll(sel).forEach(function (el) {
      if (el.dataset.v4) return; el.dataset.v4 = 1;
      if (el.closest(APP)) return; // no entrance animations inside the dashboard, admin or player
      if (!io) return;
      var sib = [].filter.call(el.parentElement.children, function (c) { return c.matches(sel); });
      el.style.setProperty('--sd', (Math.min(sib.indexOf(el), 6) * 0.09) + 's');
      el.classList.add('v4r'); io.observe(el);
    });
  }
  arm();
  addEventListener('hashchange', function () { setTimeout(arm, 60); });
  if ('MutationObserver' in window) {
    var mt = 0;
    new MutationObserver(function () { clearTimeout(mt); mt = setTimeout(arm, 250); }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- 5. spotlight + tilt, magnetic buttons, progress ---------- */
  if (FINE && !RM) {
    var TS = '.cg .cc, .atile, .feats3 > div, .v4face';
    document.addEventListener('pointermove', function (e) {
      var el = e.target.closest && e.target.closest(TS);
      if (!el || el.closest(APP)) return;
      var r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
      el.style.setProperty('--my', (py * 100).toFixed(1) + '%');
      if (!el.classList.contains('v4face')) {
        el.style.setProperty('--ry', ((px - 0.5) * 7).toFixed(2) + 'deg');
        el.style.setProperty('--rx', ((0.5 - py) * 7).toFixed(2) + 'deg');
      }
    }, { passive: true });
    document.addEventListener('pointerout', function (e) {
      var el = e.target.closest && e.target.closest(TS);
      if (el && !el.contains(e.relatedTarget)) { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); }
    });
    var MS = '.v3btn, .v3btn2, .aend .btn, .aend a.v3btn';
    document.addEventListener('pointermove', function (e) {
      var b = e.target.closest && e.target.closest(MS);
      if (!b) return;
      var r = b.getBoundingClientRect();
      b.style.translate = ((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1) + 'px ' + ((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1) + 'px';
    }, { passive: true });
    document.addEventListener('pointerout', function (e) {
      var b = e.target.closest && e.target.closest(MS);
      if (b && !b.contains(e.relatedTarget)) b.style.translate = '';
    });
  }
})();

/* Courses page: search + category chips + count */
(function(){
  var g=document.querySelector('#all-courses .cg');if(!g)return;
  var q=document.getElementById('ac8q'),cw=document.getElementById('ac8c'),n=document.getElementById('ac8n'),e0=document.getElementById('ac8e0'),x=document.getElementById('ac8x');
  var cat='All',busy=false;
  function list(){try{return (window.LF&&LF.visible())||[]}catch(e){return []}}
  function apply(){
    if(busy)return;busy=true;
    var v=list(),cards=[].slice.call(g.children).filter(function(c){return !c.classList.contains('empty')});
    var cats=['All'];v.forEach(function(c){var k=c.cat||'Other';if(cats.indexOf(k)<0)cats.push(k)});
    if(cats.indexOf(cat)<0)cat='All';
    cw.innerHTML=cats.map(function(k){return '<button type="button" role="tab" aria-selected="'+(k===cat)+'" data-c="'+k.replace(/"/g,'&quot;')+'">'+k.replace(/</g,'&lt;')+'</button>'}).join('');
    var t=(q.value||'').trim().toLowerCase(),shown=0;
    cards.forEach(function(el,i){var c=v[i]||{};var ok=(cat==='All'||(c.cat||'Other')===cat)&&(!t||((c.t||'')+' '+(c.d||'')+' '+(c.cat||'')+' '+(c.by||'')).toLowerCase().indexOf(t)>=0);el.hidden=!ok;if(ok)shown++});
    n.textContent=(cat==='All'?'All courses':cat)+' · '+shown+(shown===1?' course':' courses');
    e0.hidden=shown>0||!cards.length;
    setTimeout(function(){busy=false},0);
  }
  new MutationObserver(apply).observe(g,{childList:true});
  cw.addEventListener('click',function(ev){var b=ev.target.closest('[data-c]');if(!b)return;cat=b.dataset.c;apply()});
  q.addEventListener('input',apply);x.addEventListener('click',function(){q.value='';cat='All';apply()});
  apply();
})();

/* Learnify Skill backend bridge: connects the site to /api (Netlify Functions + MongoDB).
   It offers the small `claude.use()` interface the page was written against, so the
   same admin and data code works on the live site. Loaded in <head>, before the page script. */
(function () {
  if (window.claude) return;
  const API = '/api';
  async function j(path, opt = {}) {
    const r = await fetch(API + path, { credentials: 'same-origin', ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Something went wrong. Please try again.'); e.status = r.status; e.code = 'invalid_argument'; e.data = d; throw e; }
    return d;
  }
  // remember who referred this visitor (?ref=CODE)
  // Referral link: remembered for 30 days (last link clicked wins), and each visit counted once per session.
  try {
    const ref = (new URLSearchParams(location.search).get('ref') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (ref) {
      localStorage.setItem('lf_ref', ref); localStorage.setItem('lf_ref_at', String(Date.now()));
      if (sessionStorage.getItem('lf_click') !== ref) { sessionStorage.setItem('lf_click', ref); fetch('/api/ref/click', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: ref }), keepalive: true }).catch(() => {}); }
    } else if (Date.now() - (+localStorage.getItem('lf_ref_at') || 0) > 30 * 864e5) { localStorage.removeItem('lf_ref'); localStorage.removeItem('lf_ref_at'); }
  } catch (e) {}

  let me = null, enrolled = [], pub = null, isReady = false;
  const listeners = new Set();
  const EMPTY = { courses: [], settings: {}, reviews: [], jobs: [], missions: [], packages: [] };
  async function refresh() {
    try { pub = await j('/public' + (me && me.role === 'admin' ? '?admin=1' : '')); } catch (e) { pub = pub || EMPTY; }
    listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  }
  async function loadMe() { try { const d = await j('/me'); me = d.user; enrolled = d.enrolled || []; } catch (e) { me = null; enrolled = []; } }
  const ready = (async () => { await loadMe(); await refresh(); isReady = true; })();

  const snap = list => ({ docs: list.map(d => ({ id: d.id, exists: true, data: () => d })), size: list.length, empty: !list.length, metadata: { fromCache: false, hasPendingWrites: false } });
  const colData = name => !pub ? [] : name === 'courses' ? pub.courses.map(c => ({ ...c, id: c.s })) : (pub[name] || []);
  function docRef(path) {
    const [col, id] = path.split('/');
    return {
      id, path,
      onSnapshot(next) {
        const f = () => next(col === 'site' ? { id, exists: !!pub, data: () => (pub ? pub.settings : {}) } : (() => { const d = colData(col).find(x => x.id === id); return { id, exists: !!d, data: () => d }; })());
        listeners.add(f); ready.then(f); return () => listeners.delete(f);
      },
      async get() { await ready; const d = col === 'site' ? pub.settings : colData(col).find(x => x.id === id); return { id, exists: !!d, data: () => d }; },
      async set(body) {
        if (col === 'courses') await j('/admin/courses/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(body) });
        else if (col === 'site') await j('/admin/settings', { method: 'PUT', body: JSON.stringify(body) });
        else await j(`/admin/${col}/` + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(body) });
        await refresh();
      },
      async delete() {
        await j((col === 'courses' ? '/admin/courses/' : `/admin/${col}/`) + encodeURIComponent(id), { method: 'DELETE' });
        await refresh();
      }
    };
  }
  function colRef(name) {
    const self = {
      path: name, orderBy() { return self; }, limit() { return self; }, where() { return self; },
      onSnapshot(next) { const f = () => next(snap(colData(name))); listeners.add(f); ready.then(f); return () => listeners.delete(f); },
      async get() { await ready; return snap(colData(name)); },
      async add(d) { const r = await j('/admin/' + name, { method: 'POST', body: JSON.stringify(d) }); await refresh(); return docRef(name + '/' + r.id); },
      doc(id) { return docRef(name + '/' + id); }
    };
    return self;
  }
  const db = { collection: colRef, doc: docRef };
  const user = {
    async canEdit() { await ready; return !!(me && me.role === 'admin'); },
    async isOwner() { await ready; return !!(me && me.role === 'admin'); },
    async can() { await ready; return !!(me && me.role === 'admin'); },
    async id() { await ready; return me ? me.id : null; },
    async me() { await ready; return me; }
  };
  function shrink(file) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 1400, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        let q = 0.85, out = c.toDataURL('image/webp', q);
        while (out.length > 650000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/webp', q); }
        res(out);
      };
      img.onerror = () => rej(new Error('Could not read this image'));
      img.src = url;
    });
  }
  const assets = {
    async upload(file) {
      if (!/^image\//.test(file.type)) throw new Error('Videos go on Google Drive. Paste the Drive link in the lesson instead.');
      const data = await shrink(file);
      const r = await j('/admin/images', { method: 'POST', body: JSON.stringify({ data }) });
      return { id: r.id, url: '/api/img/' + r.id };
    }
  };
  window.claude = { use: async name => { await ready; return name === 'db' ? db : name === 'user' ? (me ? user : user) : name === 'assets' ? (me && me.role === 'admin' ? assets : null) : null; } };

  /* ---------- payments ---------- */
  let rzpLoad = null;
  function loadRzp() {
    if (window.Razorpay) return Promise.resolve();
    return rzpLoad ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = res; s.onerror = () => { rzpLoad = null; rej(new Error('Could not load Razorpay')); }; document.head.appendChild(s); });
  }
  function toast(msg, ok) {
    let t = document.getElementById('lfToast');
    if (!t) { t = document.createElement('div'); t.id = 'lfToast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.className = ok ? 'ok' : 'bad'; t.classList.add('on');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ok ? 4200 : 12000);
  }
  const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
  const savedRef = () => { try { return localStorage.getItem('lf_ref') || ''; } catch (e) { return ''; } };
  // Checkout sheet: shows the market value, applies a promo code, then opens Razorpay.
  function checkout(kind, id) {
    return new Promise(resolve => {
      let sh = document.getElementById('lfCo');
      if (sh) sh.remove();
      sh = document.createElement('div'); sh.id = 'lfCo'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-label', 'Checkout');
      sh.innerHTML = `<div class="co-card"><button type="button" class="co-x" aria-label="Close">×</button><p class="co-eye">Checkout</p><h3 class="co-t">…</h3>
        <div class="co-price"><s class="co-was" hidden></s><b class="co-now">…</b><span class="co-tag" hidden>Promo applied</span></div>
        <form class="co-pf" novalidate><label for="coCode">Promo code</label><div class="co-row"><input id="coCode" autocomplete="off" autocapitalize="characters" placeholder="Enter promo code"><button type="submit" class="co-ap">Apply</button></div><small class="co-msg"></small></form>
        <button type="button" class="co-pay btn btn-main">Continue to pay</button><p class="co-safe">Secure payment by Razorpay · UPI, cards, net banking</p></div>`;
      document.body.appendChild(sh); requestAnimationFrame(() => sh.classList.add('on'));
      const $ = q => sh.querySelector(q), inp = $('#coCode');
      let code = '';
      const close = v => { sh.classList.remove('on'); setTimeout(() => sh.remove(), 250); resolve(v); };
      $('.co-x').onclick = () => close(null); sh.addEventListener('click', e => { if (e.target === sh) close(null); });
      const show = (d, tried) => {
        $('.co-now').textContent = inr(d.price);
        const w = $('.co-was'); w.hidden = !(d.ok && d.was > d.price); w.textContent = inr(d.was);
        $('.co-tag').hidden = !d.ok;
        $('.co-pay').textContent = 'Pay ' + inr(d.price);
        const m = $('.co-msg');
        if (d.ok) { m.textContent = `Code ${d.code} applied. You save ${inr(d.was - d.price)}.`; m.className = 'co-msg ok'; }
        else { m.textContent = tried ? 'This code is not valid.' : (d.was > d.offer ? `Have a promo code? Pay just ${inr(d.offer)}.` : ''); m.className = 'co-msg' + (tried ? ' bad' : ''); }
      };
      const check = async (c, tried) => {
        try { const d = await j(`/promo?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&code=${encodeURIComponent(c)}`); code = d.ok ? d.code : ''; if (d.ok && !inp.value) inp.value = d.code; if (d.title) $('.co-t').textContent = d.title; show(d, tried && !!c); }
        catch (e) { $('.co-msg').textContent = e.message; $('.co-msg').className = 'co-msg bad'; }
      };
      $('.co-pf').onsubmit = e => { e.preventDefault(); check(inp.value.trim(), true); };
      $('.co-pay').onclick = () => close({ promo: code });
      const pre = savedRef(); inp.value = pre;
      $('.co-t').textContent = kind === 'package' ? 'Package' : 'Course';
      check(pre, false).then(() => {});
    });
  }
  async function buy(kind, id) {
    await ready;
    if (!me) { try { sessionStorage.setItem('lf_after', `buy:${kind}:${id}`); } catch (e) {} toast('Please log in or create an account to enrol.'); location.hash = '#login'; return; }
    const pick = await checkout(kind, id);
    if (!pick) return;
    try {
      const [o] = await Promise.all([j('/pay/order', { method: 'POST', body: JSON.stringify({ kind, id, promo: pick.promo, ref: savedRef() }) }), loadRzp()]);
      const rz = new window.Razorpay({
        key: o.keyId, order_id: o.rpOrderId, amount: o.amount, currency: 'INR', name: 'Learnify Skill', description: o.title,
        prefill: { name: o.name, email: o.email, contact: o.phone }, theme: { color: '#5b1ff3' },
        handler: async resp => {
          try {
            const v = await j('/pay/verify', { method: 'POST', body: JSON.stringify(resp) });
            await loadMe(); await refresh(); toast('Payment successful. Your course is unlocked!', true);
            location.hash = '#watch-' + (v.slugs[0] || '');
          } catch (e) { toast('Payment received. If the course is not unlocked in a minute, contact us.'); }
        }
      });
      rz.on('payment.failed', () => toast('Payment failed. No money was taken; please try again.'));
      rz.open();
    } catch (e) { toast(e.message); }
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-buy]'); if (!b) return; e.preventDefault(); const [kind, ...rest] = b.dataset.buy.split(':'); buy(kind, rest.join(':')); });

  // Partner activation: the affiliate pays only Learnify's share for a student's course.
  async function partnerBuy(kind, id, email) {
    const [o] = await Promise.all([j('/partner/order', { method: 'POST', body: JSON.stringify({ kind, id, email }) }), loadRzp()]);
    return new Promise((resolve, reject) => {
      const rz = new window.Razorpay({
        key: o.keyId, order_id: o.rpOrderId, amount: o.amount, currency: 'INR', name: 'Learnify Skill', description: o.title,
        prefill: { name: o.name, email: o.email, contact: o.phone }, theme: { color: '#5b1ff3' },
        handler: async resp => { try { await j('/pay/verify', { method: 'POST', body: JSON.stringify(resp) }); toast('Payment done. The student’s course is active.', true); resolve(); } catch (e) { reject(new Error('Payment received. If the course is not active in a minute, contact us.')); } },
        modal: { ondismiss: () => reject(new Error('Payment was not completed.')) }
      });
      rz.on('payment.failed', () => reject(new Error('Payment failed. No money was taken; please try again.')));
      rz.open();
    });
  }
  window.LFAPI = {
    j, ready, refresh, toast, buy, partnerBuy,
    get isReady() { return isReady; },
    me: () => me, enrolled: () => (me && me.role === 'admin' && pub ? (pub.courses || []).filter(c => c.status === 'live').map(c => c.s) : enrolled.slice()),
    async reloadMe() { await loadMe(); return me; },
    async login(email, password) { const d = await j('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }); me = d.user; await loadMe(); await refresh(); return me; },
    async signup(f) { let ref = ''; try { ref = localStorage.getItem('lf_ref') || ''; } catch (e) {} const d = await j('/auth/signup', { method: 'POST', body: JSON.stringify({ ...f, ref }) }); me = d.user; await loadMe(); await refresh(); return me; },
    async logout() { try { await j('/auth/logout', { method: 'POST', body: '{}' }); } catch (e) {} me = null; enrolled = []; await refresh(); },
    resumeAfterLogin() { let a = null; try { a = sessionStorage.getItem('lf_after'); sessionStorage.removeItem('lf_after'); } catch (e) {} if (a && a.startsWith('buy:')) { const [, kind, ...id] = a.split(':'); setTimeout(() => buy(kind, id.join(':')), 300); return true; } return false; }
  };
})();

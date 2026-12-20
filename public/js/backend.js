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
  // A slow network or a brief server hiccup must not log the student out: only a real "not logged in" answer does.
  async function loadMe() {
    for (let i = 0; i < 3; i++) {
      try { const d = await j('/me'); me = d.user; enrolled = d.enrolled || []; return; }
      catch (e) {
        if (e.status === 401 || e.status === 403) { me = null; enrolled = []; return; }
        if (i < 2) await new Promise(r => setTimeout(r, 600 * (i + 1)));
      }
    }
  }
  // /me and /public load side by side; only an admin needs the extra admin copy of /public afterwards.
  // Opening the dashboard: ask for the earnings numbers at the same time as the account, not after it.
  try { if (/^#(dashboard$|dash-)/.test(location.hash)) window.__lfAff = j('/affiliate').catch(() => null); } catch (e) {}
  const ready = (async () => {
    const pubP = j('/public').then(d => { pub = d; }, () => {});
    await loadMe();
    if (me && me.role === 'admin') await refresh();
    else { await pubP; if (!pub) pub = EMPTY; listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } }); }
    isReady = true;
  })();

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

  function callback(src) {
    let sh = document.getElementById('lfCo'); if (sh) sh.remove();
    try { localStorage.setItem('lf_cb_at', String(Date.now())); } catch (e) {}
    const courses = ((window.LF && window.LF.visible && window.LF.visible()) || []).map(c => c.t).filter(Boolean).slice(0, 8);
    sh = document.createElement('div'); sh.id = 'lfCo'; sh.className = 'cb5'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-label', 'Request a call back');
    const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    sh.innerHTML = `<div class="co-card"><button type="button" class="co-x" aria-label="Close">×</button><div class="cb5-in"><p class="co-eye">Free career call</p><h3 class="co-t">Not sure which skill is right for you?</h3><p class="cb5-s">Leave your number. A Learnify mentor will call you within 24 hours, free, no pressure.</p>
      <form class="cb5-f" novalidate><label>Your name<input name="name" autocomplete="name" required placeholder="Full name"></label><label>Phone number<span class="cb5-ph"><i>+91</i><input name="phone" inputmode="numeric" autocomplete="tel-national" maxlength="10" required placeholder="10-digit mobile number"></span></label>
      <label>Interested in<select name="interest"><option value="">Not sure yet, help me choose</option>${courses.map(c => `<option>${esc(c)}</option>`).join('')}<option>Earning as an affiliate</option></select></label>
      <button type="submit" class="btn btn-main co-pay">Request a call back</button><small class="co-msg" role="status"></small></form>
      <ul class="cb5-p"><li>Talk to a real mentor</li><li>Get a personal learning plan</li><li>Know exactly what you will earn</li></ul></div></div>`;
    document.body.appendChild(sh); requestAnimationFrame(() => sh.classList.add('on'));
    const close = () => { sh.classList.remove('on'); setTimeout(() => sh.remove(), 250); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', onKey);
    sh.querySelector('.co-x').onclick = close; sh.addEventListener('click', e => { if (e.target === sh) close(); });
    const f = sh.querySelector('form'), m = sh.querySelector('.co-msg');
    setTimeout(() => f.name.focus(), 300);
    f.phone.oninput = () => { f.phone.value = f.phone.value.replace(/\D/g, '').slice(0, 10); };
    f.onsubmit = async e => {
      e.preventDefault(); const name = f.name.value.trim(), phone = f.phone.value.trim();
      if (!name) { m.textContent = 'Please enter your name.'; m.className = 'co-msg bad'; f.name.focus(); return; }
      if (!/^[6-9]\d{9}$/.test(phone)) { m.textContent = 'Please enter a valid 10-digit mobile number.'; m.className = 'co-msg bad'; f.phone.focus(); return; }
      const b = f.querySelector('button'); b.disabled = true; b.textContent = 'Sending…';
      try { await j('/lead', { method: 'POST', body: JSON.stringify({ name, phone, interest: f.interest.value, src: src || 'site', ref: savedRef() }) });
        sh.querySelector('.cb5-in').innerHTML = `<div class="cb5-ok"><span class="cb5-tick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><h3 class="co-t">Request received</h3><p class="cb5-s">Thanks ${esc(name.split(' ')[0])}! Our mentor will call you on +91 ${esc(phone)} within 24 hours.</p><a class="btn btn-main co-pay cb5wa" target="_blank" rel="noopener" href="https://wa.me/918398893178?text=${encodeURIComponent('Hi Learnify Skills, I want to learn digital skills.\nI requested a free call back.\nName: ' + name + '\nPhone: ' + phone + (f.interest.value ? '\nInterested in: ' + f.interest.value : ''))}">Message us on WhatsApp</a><button type="button" class="btn btn-alt co-pay">Done</button></div>`;
        sh.querySelector('.cb5-ok .btn-alt').onclick = close;
      } catch (err) { m.textContent = err.message || 'Could not send. Please try again.'; m.className = 'co-msg bad'; b.disabled = false; b.textContent = 'Request a call back'; }
    };
  }
  const fab = () => {
    let b = document.getElementById('cbFab');
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.id = 'cbFab'; b.dataset.callback = 'float'; b.setAttribute('aria-label', 'Request a free call back');
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg><span>Free call</span>'; document.body.appendChild(b); }
    b.hidden = /^#?(dashboard|admin|watch|login|reset|verify|join|course-)/.test(window.LFh ? LFh() : location.hash) || !!me;
  };
  window.addEventListener('hashchange', fab); setTimeout(fab, 1200);
  document.addEventListener('click', e => { const t = e.target.closest('[data-callback]'); if (t) { e.preventDefault(); callback(t.dataset.callback || 'button'); } });
  setTimeout(() => {
    try { if (me || document.getElementById('lfCo')) return; if (Date.now() - (+localStorage.getItem('lf_cb_at') || 0) < 7 * 864e5) return; } catch (e) { return; }
    const h = window.LFh ? LFh() : location.hash.replace('#', ''); if (h && !['home', 'top', ''].includes(h)) return;
    callback('auto');
  }, 45000);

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
    callback,
    j, ready, refresh, toast, buy, partnerBuy,
    get isReady() { return isReady; },
    me: () => me, enrolled: () => (me && me.role === 'admin' && pub ? (pub.courses || []).filter(c => c.status === 'live').map(c => c.s) : enrolled.slice()),
    async reloadMe() { await loadMe(); return me; },
    async login(email, password, remember = true) { const d = await j('/auth/login', { method: 'POST', body: JSON.stringify({ email, password, remember }) }); me = d.user; await loadMe(); await refresh(); return me; },
    async signup(f) { let ref = ''; try { ref = localStorage.getItem('lf_ref') || ''; } catch (e) {} const d = await j('/auth/signup', { method: 'POST', body: JSON.stringify({ ...f, ref }) }); me = d.user; await loadMe(); await refresh(); return me; },
    async logout() { try { await j('/auth/logout', { method: 'POST', body: '{}' }); } catch (e) {} me = null; enrolled = []; await refresh(); },
    resumeAfterLogin() { let a = null; try { a = sessionStorage.getItem('lf_after'); sessionStorage.removeItem('lf_after'); } catch (e) {} if (a && a.startsWith('buy:')) { const [, kind, ...id] = a.split(':'); setTimeout(() => buy(kind, id.join(':')), 300); return true; } return false; }
  };
})();

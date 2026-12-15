// Cloudflare entry point.
// Pages, CSS, JS and images are served straight from ./public (free, unlimited, no badge).
// /api/* requests:
//   - if MONGODB_URI is set in Cloudflare, they run here, in one Durable Object that keeps a
//     single MongoDB connection open;
//   - until then, they are passed to the existing backend on Netlify (same code, same
//     database), so the site works fully in the meantime.
import { DurableObject } from 'cloudflare:workers';
import handler from './netlify/functions/api.mjs';
import { hmacHex } from './netlify/functions/lib/core.mjs';

const FALLBACK_API = 'https://learnify-qvrc.netlify.app';

function loadEnv(env) {
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') process.env[k] = v;
}

/* Lead alerts by email: Cloudflare Email Routing "send_email" binding (to the verified owner Gmail). */
const b64 = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i++) o += String.fromCharCode(b[i]); return btoa(o).replace(/.{1,76}/g, '$&\r\n'); };
function makeNotifier(env) {
  if (!env.MAIL) return null;
  return async (subject, html, text) => {
    const { EmailMessage } = await import('cloudflare:email');
    const from = env.MAIL_NOTIFY_FROM || 'workshop@learnifyskill.com', to = env.MAIL_NOTIFY_TO || 'learnifyskill1@gmail.com';
    const bd = 'lf' + crypto.randomUUID().replace(/-/g, '');
    const raw = [`From: Learnify Skill <${from}>`, `To: ${to}`, `Subject: =?UTF-8?B?${b64(subject).replace(/\r\n/g, '')}?=`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@learnifyskill.com>`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${bd}"`, '',
      `--${bd}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text),
      `--${bd}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html), `--${bd}--`, ''].join('\r\n');
    try {
      await env.MAIL.send({ to, from: { email: from, name: 'Learnify Skill' }, subject, html, text });
    } catch (e1) {
      console.error('Mail (object API) failed:', e1 && (e1.code || ''), e1 && e1.message);
      await env.MAIL.send(new EmailMessage(from, to, raw));
    }
    return true;
  };
}

export class Api extends DurableObject {
  constructor(state, env) { super(state, env); loadEnv(env); globalThis.LF_NOTIFY = makeNotifier(env); globalThis.LF_MEDIA = env.MEDIA || null; }
  async fetch(request) { return handler(request); }
}

const SITE_HOST = 'learnifyskill.com';

async function proxy(request, base) {
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, base);
  const headers = new Headers(request.headers);
  headers.delete('host');
  const init = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();
  const res = await fetch(target, init);
  const out = new Headers(res.headers);
  out.set('cache-control', 'no-store');
  return new Response(res.body, { status: res.status, headers: out });
}


/* Real pages for search engines: each clean URL gets its own title, description, canonical and schema. */
const B = ' | Learnify Skill';
const COURSE_SEO = {
  'meta-ads': ['Meta Ads Course in Hindi – Facebook & Instagram Ads Live Classes', 'Learn Facebook & Instagram ads from scratch in simple Hinglish: campaign setup, lead generation, pixels, retargeting and scaling client accounts. Daily live classes, recordings and doubt support.'],
  'video-editing': ['Video Editing Course in Hindi – Reels, CapCut & Premiere Pro', 'Learn video editing in Hinglish: hooks and scripts, reels, CapCut and Premiere Pro, AI tools for thumbnails and getting freelance editing clients. Live classes with recordings.'],
  'ai-automation': ['AI & Automation Course in Hindi – ChatGPT, AI Tools & No-code Automation', 'Use ChatGPT, AI image, voice and video tools and no-code automation for work and business, and sell AI services to clients. Practical live classes in simple Hinglish.'],
  'web-development': ['Web Development Course in Hindi – Business Websites & Landing Pages', 'Build business websites and landing pages with no-code builders, WordPress and HTML & CSS basics, then take them live with a domain and hosting. Live classes in Hinglish.']
};
const PAGE_SEO = {
  '/about': ['About Learnify Skill – Founders Vijay Ramawat & Akash Patel', 'Learnify Skill is an online academy for practical digital skills, founded by Vijay Ramawat and Akash Patel to help students learn skills, freelance and earn.'],
  '/courses': ['Online Digital Skills Courses in Hindi – Meta Ads, Video Editing, AI & Web', 'All Learnify Skill courses: Meta Ads, Video Editing, AI & Automation and Web Development. Daily live classes, recordings and doubt support in simple Hinglish.'],
  '/free-workshop': ['Free Daily Digital Skills Workshop at 6 PM', 'Join the free Learnify Skill workshop every day at 6 PM. Understand Meta Ads, Video Editing, AI and Web Development and the freelancing opportunities in each. Book your free slot.'],
  '/packages': ['Course Packages & All-Skills Combo Offer', 'Learnify Skill course packages: single skill or the all 4 skills combo at a special price, with live classes and recordings.'],
  '/jobs': ['Jobs, Internships & Freelance Opportunities', 'Jobs, internships and freelance opportunities for Learnify Skill students in digital marketing, video editing, AI and web development.'],
  '/contact': ['Contact Learnify Skill – WhatsApp, Email & Support', 'Talk to the Learnify Skill team on WhatsApp or email for course details, payments and student support.'],
  '/login': ['Log in or Sign up', 'Log in to your Learnify Skill account to watch classes, track progress and earn with your affiliate link.'],
  '/privacy-policy': ['Privacy Policy', 'How Learnify Skill collects, uses and protects your personal information.'],
  '/terms': ['Terms & Conditions', 'Terms and conditions for using Learnify Skill courses and website.'],
  '/refund-policy': ['Refund & Cancellation Policy', 'Refund and cancellation policy for Learnify Skill courses.'],
  '/shipping-policy': ['Delivery Policy', 'How Learnify Skill delivers course access after purchase.']
};
for (const [k, v] of Object.entries(COURSE_SEO)) PAGE_SEO['/courses/' + k] = v;
const escH = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function seoHtml(html, origin, path) {
  const m = PAGE_SEO[path]; if (!m) return html;
  const t = escH(m[0] + B), d = escH(m[1]), u = origin + path;
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${d}">`)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${u}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${u}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${t}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${d}">`);
  const crumbs = [{ n: 'Home', u: origin + '/' }];
  if (path.startsWith('/courses/')) crumbs.push({ n: 'Courses', u: origin + '/courses' });
  crumbs.push({ n: m[0].split(' – ')[0], u });
  const ld = [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.n, item: c.u })) }];
  if (path.startsWith('/courses/')) ld.push({ '@context': 'https://schema.org', '@type': 'Course', name: m[0].split(' – ')[0], description: m[1], url: u, inLanguage: ['hi', 'en'],
    provider: { '@type': 'Organization', name: 'Learnify Skill', sameAs: origin + '/' },
    hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'online', courseWorkload: 'PT1H' } });
  return html.replace('</head>', ld.map(x => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('') + '</head>');
}

/* Signed course videos from R2, with range requests so the player can seek. */
async function serveMedia(request, env, url, ctx) {
  const path = decodeURIComponent(url.pathname), e = Number(url.searchParams.get('e') || 0), sig = url.searchParams.get('s') || '';
  const good = env.JWT_SECRET && e > Date.now() / 1000 && sig === hmacHex(env.JWT_SECRET, 'media:' + path + ':' + e).slice(0, 32);
  if (!good) return new Response('This video link has expired. Please reload the lesson.', { status: 403 });
  if (!env.MEDIA) return new Response('Media storage is not connected', { status: 503 });
  const key = path.slice('/media/'.length);
  const rh = request.headers.get('range');
  // Edge cache: after the first view, videos are served from the Cloudflare data centre nearest the student (fast start, smooth seeking).
  const cacheKey = new Request(url.origin + '/__mediacache/' + key);
  const cache = caches.default;
  try {
    const hit = await cache.match(new Request(cacheKey.url, { headers: rh ? { range: rh } : {} }));
    if (hit) { const h = new Headers(hit.headers); h.set('cache-control', 'private, max-age=3600'); h.set('x-lf-cache', 'hit'); return new Response(request.method === 'HEAD' ? null : hit.body, { status: hit.status, headers: h }); }
  } catch (e) {}
  if (ctx && env.MEDIA && (!rh || /^bytes=0-/.test(rh))) ctx.waitUntil((async () => {
    try {
      const full = await env.MEDIA.get(key); if (!full || full.size > 450e6) return;
      const ch = new Headers(); full.writeHttpMetadata(ch); ch.set('content-type', ch.get('content-type') || 'video/mp4');
      ch.set('cache-control', 'public, max-age=2592000'); ch.set('content-length', String(full.size)); ch.set('accept-ranges', 'bytes');
      await cache.put(cacheKey, new Response(full.body, { status: 200, headers: ch }));
    } catch (e) {}
  })());
  let range;
  const m = rh && /bytes=(\d*)-(\d*)/.exec(rh);
  if (m) range = m[1] === '' ? { suffix: Number(m[2]) } : m[2] === '' ? { offset: Number(m[1]) } : { offset: Number(m[1]), length: Number(m[2]) - Number(m[1]) + 1 };
  const obj = await env.MEDIA.get(key, range ? { range } : {});
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('accept-ranges', 'bytes'); h.set('cache-control', 'private, max-age=3600'); h.set('content-type', h.get('content-type') || 'video/mp4');
  if (range && obj.range) {
    const off = obj.range.offset ?? (obj.size - obj.range.suffix), len = obj.range.length ?? (obj.size - off);
    h.set('content-range', `bytes ${off}-${off + len - 1}/${obj.size}`); h.set('content-length', String(len));
    return new Response(request.method === 'HEAD' ? null : obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers: h });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // One home: the old workers.dev link and www both move visitors to learnifyskill.com (the API keeps working everywhere).
    if ((url.hostname.endsWith('.workers.dev') || url.hostname === 'www.' + SITE_HOST) && (url.pathname === '/' || url.pathname === '/index.html' || PAGE_SEO[url.pathname]))
      return Response.redirect(`https://${SITE_HOST}${url.pathname}${url.search}`, 301);
    if (url.pathname.startsWith('/media/')) return serveMedia(request, env, url, ctx);
    if (url.pathname === '/api/_diag') {
      // Public, non-secret setup check: which backend runs and which Razorpay Key ID it sees.
      const t = v => String(v || '').replace(/[\s"'`]/g, '');
      const id = t(env.RAZORPAY_KEY_ID), sec = t(env.RAZORPAY_KEY_SECRET);
      return Response.json({ backend: env.MONGODB_URI ? 'cloudflare' : 'netlify-fallback', keyId: id || null,
        secretChars: sec.length, mode: id.startsWith('rzp_live_') ? 'live' : id.startsWith('rzp_test_') ? 'test' : 'unknown',
        at: new Date().toISOString() }, { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!env.MONGODB_URI) {
        const r = await proxy(request, env.API_FALLBACK || FALLBACK_API);
        const h = new Headers(r.headers); h.set('x-lf-backend', 'netlify-fallback');
        return new Response(r.body, { status: r.status, headers: h });
      }
      const id = env.API.idFromName('main');
      const res = await env.API.get(id, { locationHint: 'apac' }).fetch(request); // near the Mumbai database
      if (res.status >= 400 && url.pathname.startsWith('/api/pay/')) {
        const text = await res.clone().text();
        console.log('API error', res.status, url.pathname, text.slice(0, 400)); // visible in Cloudflare logs
      }
      return res;
    }
    if (url.pathname === '/robots.txt')
      return new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${url.origin}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    if (url.pathname === '/sitemap.xml')
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', ...Object.keys(PAGE_SEO).filter(p => p !== '/login')].map(p => `<url><loc>${url.origin}${p}</loc><changefreq>weekly</changefreq><priority>${p === '/' ? '1.0' : p.startsWith('/courses') ? '0.9' : '0.6'}</priority></url>`).join('')}</urlset>\n`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
    if (PAGE_SEO[cleanPath] && cleanPath !== url.pathname) return Response.redirect(url.origin + cleanPath + url.search, 301);
    if (PAGE_SEO[url.pathname]) {
      const r = await env.ASSETS.fetch(new Request(url.origin + '/', request));
      const html = seoHtml((await r.text()).replaceAll('__ORIGIN__', url.origin), url.origin, url.pathname);
      const h = new Headers(r.headers); h.delete('content-length'); h.set('content-type', 'text/html; charset=utf-8');
      return new Response(html, { status: 200, headers: h });
    }
    const res = await env.ASSETS.fetch(request);
    // Share previews and search engines need absolute links: fill in whichever domain the site runs on.
    if ((url.pathname === '/' || url.pathname === '/index.html') && res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
      const html = (await res.text()).replaceAll('__ORIGIN__', url.origin);
      const h = new Headers(res.headers); h.delete('content-length');
      return new Response(html, { status: res.status, headers: h });
    }
    return res;
  }
};

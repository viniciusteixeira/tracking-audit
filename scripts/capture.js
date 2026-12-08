// tracking-audit · capture.js
// Paste into the page. Captures dataLayer / gtag / fbq / ttq calls and outgoing
// GA4, Meta and TikTok hits into window.__ta. Safe to run more than once.
(() => {
  const S = (window.__ta = window.__ta || { events: [], hits: [], seenHits: new Set(), started: Date.now() });
  const MAX = 3000;

  const clean = (v, d = 0) => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'function') return '[fn]';
    if (typeof v !== 'object') return v;
    if (d > 6) return '[depth]';
    if (typeof Element !== 'undefined' && v instanceof Element) return '[element]';
    if (Array.isArray(v)) return v.slice(0, 50).map((x) => clean(x, d + 1));
    const o = {};
    for (const k of Object.keys(v).slice(0, 100)) {
      if (k.startsWith('gtm.') && k !== 'gtm.uniqueEventId') continue;
      try { o[k] = clean(v[k], d + 1); } catch (e) { o[k] = '[err]'; }
    }
    return o;
  };

  const add = (source, name, params, raw) => {
    if (S.events.length >= MAX) return;
    S.events.push({ t: Date.now() - S.started, url: location.pathname, source, name: name || '(no event)', params: clean(params), raw: clean(raw) });
  };

  // dataLayer entries: plain objects or gtag "arguments"
  const fromDL = (src, x) => {
    if (!x || typeof x !== 'object') return;
    const isArgs = Object.prototype.toString.call(x) === '[object Arguments]' || (typeof x.length === 'number' && typeof x[0] === 'string' && !x.event);
    if (isArgs) {
      if (x[0] === 'event') add('gtag', x[1], x[2], Array.from(x));
      else if (x[0] === 'config' || x[0] === 'set') add('gtag:' + x[0], x[1], x[2], Array.from(x));
      return;
    }
    if (x.event && String(x.event).startsWith('gtm.')) return;
    const { event, ...rest } = x;
    add(src, event || '(state push)', rest, x);
  };

  Object.keys(window).filter((k) => /^dataLayer/i.test(k) && Array.isArray(window[k])).forEach((n) => {
    const dl = window[n];
    if (dl.__taHooked) return;
    dl.forEach((x) => fromDL('dataLayer:' + n, x));
    const orig = dl.push;
    dl.push = function (...a) { a.forEach((x) => fromDL('dataLayer:' + n, x)); return orig.apply(this, a); };
    dl.__taHooked = true;
  });

  // Meta Pixel
  if (window.fbq && !window.fbq.__taHooked) {
    (window.fbq.queue || []).forEach((a) => a && /track/.test(a[0]) && add('fbq', a[1], { ...(a[2] || {}), __options: a[3] }, Array.from(a)));
    const of = window.fbq;
    const w = function (...a) { if (/track/.test(a[0])) add('fbq', a[1], { ...(a[2] || {}), __options: a[3] }, a); return of.apply(this, a); };
    Object.assign(w, of); w.__taHooked = true; window.fbq = w;
  }

  // TikTok
  if (window.ttq && window.ttq.track && !window.ttq.__taHooked) {
    const ot = window.ttq.track.bind(window.ttq);
    window.ttq.track = (name, p, o) => { add('ttq', name, { ...(p || {}), __options: o }, [name, p, o]); return ot(name, p, o); };
    window.ttq.__taHooked = true;
  }

  // Outgoing hits (GET URLs; POST batches only expose the URL)
  const parseHit = (url) => {
    let u; try { u = new URL(url); } catch (e) { return null; }
    const q = Object.fromEntries(u.searchParams.entries());
    if (/\/g\/collect/.test(u.pathname)) {
      const p = {};
      for (const [k, v] of Object.entries(q)) if (/^(ep|epn|up|upn)\./.test(k)) p[k.split('.').slice(1).join('.')] = v;
      ['cu', 'tid', 'dl', 'dt', 'uid'].forEach((k) => q[k] && (p['_' + k] = q[k]));
      return { dest: 'GA4', name: q.en || '(batch/POST)', params: p };
    }
    if (/facebook\.com$/.test(u.hostname) && u.pathname.startsWith('/tr')) {
      const p = {};
      for (const [k, v] of Object.entries(q)) if (k.startsWith('cd[')) p[k.slice(3, -1)] = v;
      p._eventID = q.eid; p._pixel = q.id; p._dl = q.dl;
      return { dest: 'Meta', name: q.ev, params: p };
    }
    if (/tiktok\.com$/.test(u.hostname) && /\/api\/v\d\/(pixel|track)/.test(u.pathname)) return { dest: 'TikTok', name: q.event || '(POST)', params: q };
    return null;
  };
  const scanHits = () => {
    performance.getEntriesByType('resource').forEach((e) => {
      if (S.seenHits.has(e.name + e.startTime)) return;
      const h = parseHit(e.name);
      if (h) { S.seenHits.add(e.name + e.startTime); S.hits.push({ t: Math.round(performance.timeOrigin + e.startTime - S.started), ...h }); }
    });
  };
  scanHits();
  if (!S.observer && window.PerformanceObserver) {
    S.observer = new PerformanceObserver(() => scanHits());
    S.observer.observe({ type: 'resource', buffered: false });
  }
  try { performance.setResourceTimingBufferSize(5000); } catch (e) {}

  // Helpers
  S.stats = () => {
    scanHits();
    const c = (arr, k) => arr.reduce((m, x) => ((m[x[k]] = (m[x[k]] || 0) + 1), m), {});
    return { events: S.events.length, hits: S.hits.length, byEvent: c(S.events, 'name'), hitsByDest: c(S.hits, 'dest'), hitNames: c(S.hits.map((h) => ({ k: h.dest + ':' + h.name })), 'k') };
  };
  S.find = (name) => [...S.events.filter((e) => e.name === name), ...S.hits.filter((h) => h.name === name)];
  S.dump = () => JSON.stringify({ site: location.host, events: S.events, hits: S.hits });
  return S.stats();
})();

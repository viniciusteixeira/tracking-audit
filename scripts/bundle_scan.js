// tracking-audit · bundle_scan.js
// Paste into the page (async). Fetches the page's JS files and finds tracking calls.
// Results in window.__tb: summary(), snippets(name), files.
(async () => {
  const B = (window.__tb = { files: [], events: {}, errors: [] });
  const srcs = new Set([...document.scripts].map((s) => s.src).filter(Boolean));
  performance.getEntriesByType('resource').forEach((e) => /\.js(\?|$)|gtm\.js|gtag\/js/.test(e.name) && srcs.add(e.name));

  const SKIP = /(^|\/)(polyfill|react-dom|framework|webpack|recaptcha|hotjar|intercom|zendesk)/i;
  const PATTERNS = [
    { kind: 'event-key', re: /["']?event["']?\s*:\s*["'`]([A-Za-z][\w.:-]{1,60})["'`]/g },
    { kind: 'gtag', re: /gtag\(\s*["']event["']\s*,\s*["'`]([\w.:-]{2,60})["'`]/g },
    { kind: 'fbq', re: /fbq\(\s*["']track(?:Custom)?["']\s*,\s*["'`]([\w.:-]{2,60})["'`]/g },
    { kind: 'ttq', re: /ttq\.track\(\s*["'`]([\w.:-]{2,60})["'`]/g },
    { kind: 'pixel-map', re: /(?:metaPixel|pixel|fb)\s*:\s*\{\s*name\s*:\s*["'`]([\w.:-]{2,60})["'`]/g },
  ];
  const NOISE = /^(gtm\.|click$|change$|submit$|input$|keydown$|scroll$|resize$|load$|error$|message$)/;

  for (const src of srcs) {
    if (SKIP.test(src)) continue;
    let text;
    try { const r = await fetch(src, { credentials: 'omit' }); if (!r.ok) throw new Error(r.status); text = await r.text(); }
    catch (e) { B.errors.push(src + ' → ' + e.message); continue; }
    const file = src.split('/').slice(-1)[0].split('?')[0] || src;
    let hits = 0;
    for (const { kind, re } of PATTERNS) {
      re.lastIndex = 0; let m;
      while ((m = re.exec(text))) {
        const name = m[1];
        if (NOISE.test(name)) continue;
        hits++;
        const ev = (B.events[name] = B.events[name] || { kinds: new Set(), files: new Set(), count: 0, snippets: [] });
        ev.kinds.add(kind); ev.files.add(file); ev.count++;
        if (ev.snippets.length < 3) ev.snippets.push(text.slice(Math.max(0, m.index - 150), m.index + 450));
      }
    }
    // The push function: where whitelisted fields get dropped
    const pf = text.search(/dataLayer\d*\.push\(/);
    if (pf > -1) B.pushFunctions = (B.pushFunctions || []).concat({ file, snippet: text.slice(Math.max(0, pf - 600), pf + 400) });
    B.files.push({ file, bytes: text.length, hits });
  }

  // Safe to read through tools that filter URL-like characters
  const safe = (s) => s.replace(/[?&=]/g, '¦');
  B.summary = () => ({
    filesScanned: B.files.length, filesWithHits: B.files.filter((f) => f.hits).map((f) => f.file),
    errors: B.errors.length,
    events: Object.fromEntries(Object.entries(B.events).sort().map(([k, v]) => [k, { count: v.count, kinds: [...v.kinds], files: [...v.files] }])),
  });
  B.snippets = (name, i = 0) => (B.events[name] ? safe(B.events[name].snippets[i] || '') : 'not found');
  B.push = (i = 0) => (B.pushFunctions && B.pushFunctions[i] ? { file: B.pushFunctions[i].file, snippet: safe(B.pushFunctions[i].snippet) } : 'no push function found');
  return B.summary();
})();

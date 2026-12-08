// tracking-audit · audit.js
// Paste into the page after capture.js. Adds window.__ta.audit().
(() => {
  const S = window.__ta;
  if (!S) return 'Run capture.js first';

  const digits = (s) => String(s).replace(/\D/g, '');
  const validCPF = (s) => {
    const d = digits(s); if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
    const calc = (n) => { let t = 0; for (let i = 0; i < n; i++) t += +d[i] * (n + 1 - i); const r = (t * 10) % 11; return r === 10 ? 0 : r; };
    return calc(9) === +d[9] && calc(10) === +d[10];
  };
  const validCNPJ = (s) => {
    const d = digits(s); if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
    const calc = (n) => { const w = n === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2]; let t = 0; for (let i = 0; i < n; i++) t += +d[i] * w[i]; const r = t % 11; return r < 2 ? 0 : 11 - r; };
    return calc(12) === +d[12] && calc(13) === +d[13];
  };
  const luhn = (s) => { const d = digits(s); if (d.length < 13 || d.length > 19) return false; let t = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } t += n; } return t % 10 === 0; };
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const PII_KEY = /(cpf|cnpj|document|ssn|email|e_mail|phone|telefone|celular|mobile|birth|nascimento|password|senha|full_?name|address|endereco)/i;

  const mask = (v) => { const s = String(v); return s.length <= 4 ? '****' : s.slice(0, 2) + '*'.repeat(Math.min(s.length - 4, 12)) + s.slice(-2); };

  const walk = (obj, fn, path = '') => {
    if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) walk(v, fn, path ? path + '.' + k : k);
    else fn(path, obj);
  };
  const keysOf = (obj) => { const ks = []; walk(obj, (p) => ks.push(p)); return ks; };
  const hasKey = (obj, re) => keysOf(obj).some((k) => re.test(k.split('.').pop()));

  const MONEY = /(purchase|deposit|payment|pix_paid|checkout_complete|order|transaction|subscri|first_deposit|ftd|refund|revenue)/i;
  const MONEY_SKIP = /(start|init|intent|begin|view|abandon|request|withdraw)/i;
  const RESERVED = ['ad_activeview','ad_click','ad_exposure','ad_query','ad_reward','adunit_exposure','app_clear_data','app_exception','app_install','app_remove','app_store_refund','app_update','app_upgrade','dynamic_link_app_open','error','firebase_campaign','first_open','first_visit','in_app_purchase','notification_dismiss','notification_foreground','notification_open','notification_receive','os_update','page_view','screen_view','session_start','user_engagement'];

  S.audit = () => {
    const F = [];
    const add = (severity, rule, event, detail, evidence) => F.push({ severity, rule, event, detail, evidence });
    const sources = [...S.events.map((e) => ({ ...e, where: e.source })), ...S.hits.map((h) => ({ ...h, where: 'hit:' + h.dest }))];

    // 1. PII
    const piiSeen = new Set();
    sources.forEach((e) => walk(e.params, (path, v) => {
      if (v === null || v === undefined || v === '') return;
      const key = path.split('.').pop(); const s = String(v); let type = null;
      if (EMAIL.test(s)) type = 'email';
      else if (validCPF(s) && /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(s)) type = 'CPF';
      else if (validCNPJ(s)) type = 'CNPJ';
      else if (luhn(s) && /^[\d -]+$/.test(s)) type = 'card number';
      else if (/(phone|tel|celular|mobile|whats)/i.test(key) && digits(s).length >= 10) type = 'phone';
      else if (PII_KEY.test(key) && !/^(true|false|\*+|null|undefined)$/i.test(s) && !/^[a-f0-9]{64}$/i.test(s)) type = 'suspicious key';
      if (!type) return;
      const id = e.where + e.name + path + type; if (piiSeen.has(id)) return; piiSeen.add(id);
      add(type === 'suspicious key' ? 'medium' : 'critical', 'PII', e.name, `${type} in ${e.where} at "${path}"`, mask(s));
    }));

    // 2. Double conversion
    const metaPurch = S.hits.filter((h) => h.dest === 'Meta' && h.name === 'Purchase');
    metaPurch.forEach((a, i) => metaPurch.slice(i + 1).forEach((b) => {
      if (Math.abs(b.t - a.t) < 60000 && a.params._eventID !== b.params._eventID)
        add('high', 'double conversion', 'Purchase', `Meta Purchase fired twice within ${Math.round(Math.abs(b.t - a.t) / 1000)}s with different eventIDs`, `${a.params._eventID || 'none'} / ${b.params._eventID || 'none'}`);
    }));
    metaPurch.filter((h) => !h.params._eventID).forEach(() => add('high', 'no dedup id', 'Purchase', 'Meta Purchase without eventID: cannot deduplicate with Conversions API', ''));
    const ga4Purch = S.hits.filter((h) => h.dest === 'GA4' && h.name === 'purchase');
    const byTx = {}; ga4Purch.forEach((h) => { const tx = h.params.transaction_id || '(none)'; byTx[tx] = (byTx[tx] || 0) + 1; });
    Object.entries(byTx).forEach(([tx, n]) => n > 1 && add('high', 'double conversion', 'purchase', `GA4 purchase sent ${n}x with transaction_id ${tx}`, ''));
    const dlPurchLike = S.events.filter((e) => MONEY.test(e.name) && !MONEY_SKIP.test(e.name));
    dlPurchLike.forEach((a, i) => dlPurchLike.slice(i + 1).forEach((b) => {
      if (a.name !== b.name && Math.abs(b.t - a.t) < 5000) add('medium', 'possible double conversion', `${a.name} + ${b.name}`, 'Two conversion-like events within 5s; check they do not map to the same Purchase/purchase', '');
    }));

    // 3. Money events without value / currency
    const checked = new Set();
    sources.filter((e) => MONEY.test(e.name) && !MONEY_SKIP.test(e.name)).forEach((e) => {
      const id = e.where + e.name; if (checked.has(id)) return; checked.add(id);
      const hasValue = hasKey(e.params, /^(value|amount|revenue|total|price)$/i);
      const hasCur = hasKey(e.params, /^(currency|_cu)$/i);
      if (!hasValue) add('high', 'missing value', e.name, `No value/amount in ${e.where}`, keysOf(e.params).slice(0, 12).join(', '));
      else if (!hasCur) add('medium', 'missing currency', e.name, `Value without currency in ${e.where}`, '');
    });

    // 4. Naming
    const names = [...new Set(S.events.map((e) => e.name))].filter((n) => !n.startsWith('('));
    names.forEach((n) => {
      if (RESERVED.includes(n)) add('medium', 'reserved name', n, 'GA4 reserved event name pushed as custom event; map it to another name or it merges with automatic events', '');
      if (n.length > 40) add('medium', 'name too long', n, 'GA4 event names max 40 chars', '');
      if (/^(google_|ga_|firebase_)/.test(n) || !/^[A-Za-z]/.test(n)) add('medium', 'invalid name', n, 'Reserved prefix or does not start with a letter', '');
    });
    const paramKeys = new Set(); S.events.forEach((e) => keysOf(e.params).forEach((k) => paramKeys.add(k.split('.').pop())));
    const norm = {}; paramKeys.forEach((k) => { const n = k.toLowerCase().replace(/_/g, ''); (norm[n] = norm[n] || new Set()).add(k); });
    Object.values(norm).filter((s) => s.size > 1).forEach((s) => add('low', 'inconsistent naming', '-', 'Same parameter in different styles', [...s].join(' / ')));
    paramKeys.forEach((k) => k.length > 40 && add('low', 'param too long', '-', 'GA4 parameter names max 40 chars', k));

    // 5. dataLayer events never sent to GA4
    const ga4Names = new Set(S.hits.filter((h) => h.dest === 'GA4').map((h) => h.name));
    if (ga4Names.size) names.forEach((n) => !ga4Names.has(n) && add('info', 'not forwarded', n, 'Seen in dataLayer, no GA4 hit with this name (may be renamed in GTM — check)', ''));

    // 6. Declared in code but never captured
    if (window.__tb) Object.keys(window.__tb.events).forEach((n) => !names.includes(n) && !S.hits.some((h) => h.name === n) && add('info', 'not verified', n, 'Found in code, not captured at runtime', ''));

    const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    F.sort((a, b) => order[a.severity] - order[b.severity]);
    const count = F.reduce((m, f) => ((m[f.severity] = (m[f.severity] || 0) + 1), m), {});
    return { site: location.host, capturedEvents: S.events.length, capturedHits: S.hits.length, count, findings: F };
  };
  return 'audit ready: run window.__ta.audit()';
})();

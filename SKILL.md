---
name: tracking-audit
description: Audit a website's analytics tracking (dataLayer, GTM, GA4, Meta Pixel, TikTok) straight from the browser. Finds every event the site can fire, checks what really leaves the page, flags PII leaks, double-counted conversions, missing value/currency and naming problems, and generates a GTM container ready to import. Use when someone asks to audit, map or fix tracking, dataLayer events, GTM, GA4 or Pixel setup on a site.
---

# Tracking Audit

Audits a live website's tracking in 6 steps and delivers:
1. **Event map**: every event, its parameters and where it goes (GA4, Meta, TikTok)
2. **Findings**: problems ranked by severity and business impact (ROAS, funnel, privacy)
3. **GTM container** (optional): JSON to import with variables, triggers and GA4 tags

Requires a browser tool that can run JavaScript in the page (e.g. Claude in Chrome).
Scripts live in `scripts/`. Paste each file's content into the page with the browser's JavaScript tool.

## Ground rules
- **Read only.** Never submit forms, make payments, place bets or change settings on the site. The user drives any flow that needs login or money.
- **Mask personal data.** Never copy real emails, documents, phones or IDs into the report. Show the pattern (e.g. `cpf: ***.***.***-**`), never the value.
- **Code vs reality.** An event found in the code is "declared". It is "verified" only if it was captured at runtime. Always say which is which.
- **Ask before generating the GTM container** and before writing any fix the user did not ask for.

## Step 1 — Open the site and start capture
1. Open the site in a new tab.
2. Run `scripts/capture.js` in the page. It:
   - reads everything already in `dataLayer` (and any `dataLayer*` array)
   - hooks `dataLayer.push`, `gtag`, `fbq` and `ttq` for new events
   - collects outgoing hits to GA4 (`/g/collect`), Meta (`facebook.com/tr`) and TikTok
   - stores everything in `window.__ta`
3. Confirm with `window.__ta.stats()`.

Note: a page reload clears `window.__ta`. Re-run capture.js after every full navigation (SPAs keep it).

## Step 2 — Discover events in the code
Run `scripts/bundle_scan.js`. It fetches the page's JS files (site chunks + GTM container) and searches for:
`event:"..."`, `dataLayer.push({...})`, `gtag('event', ...)`, `fbq('track', ...)`, `ttq.track(...)`.

Read the result with `window.__tb.summary()`, then `window.__tb.snippets(name)` for each event that matters.
From the snippets, extract per event: category/label, parameters, and pixel mapping.
Drop false positives (UI component events, library internals). When unsure, keep it and mark "unclear".

Look especially at the **push function** itself: it often whitelists fields and silently drops others (e.g. `value`/`currency` defined but never sent). This is the most common hidden bug.

## Step 3 — Exercise the funnel
Ask the user to walk the key journey while capture runs (they log in and pay themselves; you only watch):
**page view → sign up/login → add to cart / start checkout → payment/deposit → purchase**.
After each step run `window.__ta.stats()` to confirm new events arrived.
If the user cannot do a step, keep going: those events stay "declared, not verified".

## Step 4 — Run the audit rules
Run `scripts/audit.js`, then `window.__ta.audit()`. It returns findings for:

| Rule | Severity | Why it matters |
|---|---|---|
| PII in dataLayer or hits (email, CPF/CNPJ with valid check digits, card numbers, phone in phone-like keys) | critical | Breaks GA4 policy, LGPD/GDPR risk |
| Purchase fired twice in the same flow, or Meta Purchase without `eventID` | high | Conversions double-counted, inflated ROAS |
| Money event without `value` | high | No revenue per campaign |
| Money event with `value` but no `currency` | medium | GA4 drops revenue |
| Custom event using a GA4 reserved name (`page_view`, `session_start`…) | medium | Duplicated or merged counts |
| Name breaks GA4 limits (>40 chars, reserved prefix, not starting with a letter) | medium | Event dropped |
| Same parameter in camelCase and snake_case | low | Split reports |
| Event in dataLayer but never sent to GA4 (when GA4 hits exist) | info | Gap in GTM config |

Then cross-check with Step 2: list events **declared but never captured**.

Review every finding before reporting: confirm it in the raw data (`window.__ta.find(eventName)`) and discard false positives.

## Step 5 — Report
Use this structure, short and direct:

```
# Tracking audit — <site>  (<date>)
## Summary
<N> events declared · <N> verified · <N> findings (<critical>/<high>/<medium>/<low>)
Top risk in one sentence, with business impact.

## Findings (by severity)
### [CRITICAL] <title>
- Where: <event / hit>
- Evidence: <masked>
- Impact: <ROAS / revenue / privacy / funnel>
- Fix: <one concrete change in code or GTM>

## Event map
| Event | Category/label | Parameters | GA4 | Meta | Status (verified/declared) |

## Not verified
Events found in code but not seen at runtime, and why (needs login, payment…).
```

Also save the map as JSON (`tracking-map.json`) with: push structure, global parameters, and per event `{name, params:{param: dataLayer_path}, ga4_name, meta_event, key_event, status}`.

## Step 6 — GTM container (optional)
If the user wants it, build an import file with `scripts/gtm_container.py`:

```
python3 scripts/gtm_container.py tracking-map.json --measurement-id G-XXXXXXX --out gtm-import.json
```

It creates: one Data Layer Variable (v2) per parameter path, a constant with the Measurement ID, a GA4 event-settings variable for global parameters, one Custom Event trigger and one GA4 event tag per event, all inside a folder.
Tell the user to import with **Admin → Import container → Merge (rename conflicts)** in a **new workspace**, test in Preview, and only then publish.
Map to GA4 recommended names where they fit (`sign_up`, `login`, `begin_checkout`, `add_payment_info`, `purchase`) and never send PII parameters.

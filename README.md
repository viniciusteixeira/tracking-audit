# tracking-audit — a Claude skill for growth & GTM teams

Audit any website's tracking from the browser in minutes:

- **Finds every event** the site can fire, by reading its JS bundle (dataLayer, gtag, Meta Pixel, TikTok)
- **Checks what really leaves the page**: captures dataLayer pushes and outgoing GA4 / Meta / TikTok hits
- **Flags what costs money**: PII leaks (email, CPF/CNPJ, cards), double-counted purchases (inflated ROAS), money events without value/currency, GA4 reserved names, inconsistent parameters
- **Generates a GTM container** ready to import, with variables, triggers and GA4 tags

## Install
Add the `tracking-audit` folder as a skill in Claude, with a browser tool connected (e.g. Claude in Chrome).

Then ask: *"Audit the tracking of example.com"*.

## Files
| File | What it does |
|---|---|
| `SKILL.md` | The 6-step audit workflow Claude follows |
| `scripts/capture.js` | Runtime capture of dataLayer / gtag / fbq / ttq and outgoing hits |
| `scripts/bundle_scan.js` | Finds tracking calls in the site's JS files |
| `scripts/audit.js` | Audit rules with severity |
| `scripts/gtm_container.py` | Builds a GTM import file from the event map |

The scripts also work without Claude: paste them in the DevTools console and call `__ta.stats()`, `__tb.summary()` and `__ta.audit()`.

## Limits
- Events behind login or payment are only *verified* if someone walks that flow while capture runs. The rest is reported as *declared, not verified*.
- Batched GA4 POST requests expose only the URL, so parameters are read from the dataLayer side.
- Read only: the skill never submits forms or makes payments.

MIT License

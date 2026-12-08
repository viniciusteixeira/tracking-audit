#!/usr/bin/env python3
"""tracking-audit · gtm_container.py

Builds a GTM container import file (Admin → Import container → Merge) from a tracking map.

Input map (tracking-map.json):
{
  "container_name": "example.com",
  "global_params": {"user_id": "user.id", "source": "custom_parameters.source"},
  "events": [
    {"name": "deposit_complete", "ga4_name": "purchase", "key_event": true,
     "params": {"value": "custom_parameters.value", "transaction_id": "custom_parameters.transaction_id"},
     "static_params": {"currency": "BRL"}}
  ]
}
- name: event name in the dataLayer (trigger)
- ga4_name: event name sent to GA4 (defaults to name)
- params: GA4 parameter -> dataLayer path (Data Layer Variable v2)
- static_params: GA4 parameter -> fixed value
Events with "skip": true are ignored. Never map PII paths.

Usage: python3 gtm_container.py tracking-map.json --measurement-id G-XXXX --out gtm-import.json
"""
import argparse, json, re, sys
from datetime import datetime

PII = re.compile(r"(cpf|cnpj|email|phone|telefone|celular|password|senha|document|birth)", re.I)


def T(key, value, typ="TEMPLATE"):
    return {"type": typ, "key": key, "value": str(value)}


def table(rows):
    return {"type": "LIST", "key": "eventSettingsTable", "list": [
        {"type": "MAP", "map": [T("parameter", k), T("parameterValue", v)]} for k, v in rows]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("map")
    ap.add_argument("--measurement-id", required=True)
    ap.add_argument("--out", default="gtm-import.json")
    ap.add_argument("--folder", default="Tracking audit - GA4")
    a = ap.parse_args()

    m = json.load(open(a.map))
    base = {"accountId": "0", "containerId": "0", "fingerprint": "0", "parentFolderId": "900"}
    variables, triggers, tags, dlv = [], [], [], {}
    warnings = []

    def var_for(path):
        if PII.search(path):
            warnings.append(f"skipped PII path: {path}")
            return None
        if path not in dlv:
            name = "DLV - " + path.split(".")[-1]
            if any(v["name"] == name for v in variables):
                name = "DLV - " + path
            vid = str(len(variables) + 1)
            variables.append({**base, "variableId": vid, "name": name, "type": "v", "formatValue": {},
                              "parameter": [T("dataLayerVersion", 2, "INTEGER"), T("setDefaultValue", "false", "BOOLEAN"), T("name", path)]})
            dlv[path] = name
        return "{{" + dlv[path] + "}}"

    rows = [(p, v) for p, path in (m.get("global_params") or {}).items() if (v := var_for(path))]
    vid = len(variables)
    variables.append({**base, "variableId": str(vid + 1), "name": "CONST - GA4 Measurement ID", "type": "c",
                      "formatValue": {}, "parameter": [T("value", a.measurement_id)]})
    settings = None
    if rows:
        settings = "GA4 - Event Settings (global)"
        variables.append({**base, "variableId": str(vid + 2), "name": settings, "type": "gtes",
                          "formatValue": {}, "parameter": [table(rows)]})

    for ev in m["events"]:
        if ev.get("skip"):
            continue
        n = str(len(triggers) + 1)
        ga4 = ev.get("ga4_name") or ev["name"]
        triggers.append({**base, "triggerId": n, "name": f"CE - {ev['name']}", "type": "CUSTOM_EVENT",
                         "customEventFilter": [{"type": "EQUALS", "parameter": [T("arg0", "{{_event}}"), T("arg1", ev["name"])]}]})
        prow = [(p, v) for p, path in (ev.get("params") or {}).items() if (v := var_for(path))]
        prow += list((ev.get("static_params") or {}).items())
        params = [T("sendEcommerceData", "false", "BOOLEAN"), T("eventName", ga4),
                  T("measurementIdOverride", "{{CONST - GA4 Measurement ID}}")]
        if settings:
            params.append(T("eventSettingsVariable", "{{" + settings + "}}"))
        if prow:
            params.append(table(prow))
        tags.append({**base, "tagId": n, "name": f"GA4 - {ga4} ({ev['name']})", "type": "gaawe", "parameter": params,
                     "firingTriggerId": [n], "tagFiringOption": "ONCE_PER_EVENT",
                     "monitoringMetadata": {"type": "MAP"}, "consentSettings": {"consentStatus": "NOT_SET"}})

    out = {"exportFormatVersion": 2, "exportTime": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
           "containerVersion": {
               "path": "accounts/0/containers/0/versions/0", "accountId": "0", "containerId": "0", "containerVersionId": "0",
               "container": {"path": "accounts/0/containers/0", "accountId": "0", "containerId": "0",
                             "name": m.get("container_name", "tracking-audit"), "publicId": "GTM-XXXXXXX",
                             "usageContext": ["WEB"], "fingerprint": "0"},
               "tag": tags, "trigger": triggers, "variable": variables,
               "folder": [{"accountId": "0", "containerId": "0", "folderId": "900", "name": a.folder, "fingerprint": "0"}],
               "builtInVariable": [{"accountId": "0", "containerId": "0", "type": "EVENT", "name": "Event"}],
               "fingerprint": "0"}}
    json.dump(out, open(a.out, "w"), indent=2, ensure_ascii=False)
    print(f"{a.out}: {len(tags)} tags, {len(triggers)} triggers, {len(variables)} variables")
    for w in warnings:
        print("WARNING:", w, file=sys.stderr)


if __name__ == "__main__":
    main()

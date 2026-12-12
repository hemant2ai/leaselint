"""Zero-dependency data-driven CLI & library for Indian rental leases and listings."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scrapers.acres99 import Acres99Adapter  # noqa: E402
from scrapers.base import run_adapters  # noqa: E402
from scrapers.housing import HousingAdapter  # noqa: E402
from scrapers.magicbricks import MagicbricksAdapter  # noqa: E402
from scrapers.nobroker import NoBrokerAdapter  # noqa: E402


def load_data() -> dict[str, Any]:
    return {
        "lint_rules": json.loads((DATA_DIR / "lint_rules.json").read_text(encoding="utf-8")),
        "state_rules": json.loads((DATA_DIR / "state_rules.json").read_text(encoding="utf-8")),
        "stamp_duty": json.loads((DATA_DIR / "stamp_duty.json").read_text(encoding="utf-8")),
        "city_benchmarks": json.loads((DATA_DIR / "city_benchmarks.json").read_text(encoding="utf-8")),
        "pg_rents": json.loads((DATA_DIR / "pg_rents.json").read_text(encoding="utf-8")),
        "scam_patterns": json.loads((DATA_DIR / "scam_patterns.json").read_text(encoding="utf-8")),
        "escalation_paths": json.loads((DATA_DIR / "escalation_paths.json").read_text(encoding="utf-8")),
    }


def _parse_inr(raw_num: str, suffix: str | None) -> int:
    val = float(raw_num.replace(",", ""))
    suf = (suffix or "").lower()
    if suf == "k":
        val *= 1_000
    elif suf in ("l", "lac", "lakh", "lakhs"):
        val *= 100_000
    return int(round(val))


def extract_listing_metrics(text: str) -> dict[str, Any]:
    rent = None
    deposit = None

    rent_m = re.search(
        r"(?i)(?:rent|monthly)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(k|l|lac|lakh|lakhs)?\b",
        text,
    )
    if rent_m:
        rent = _parse_inr(rent_m.group(1), rent_m.group(2))

    dep_m = re.search(
        r"(?i)(?:security\s*)?deposit\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(k|l|lac|lakh|lakhs)?\b",
        text,
    )
    if dep_m:
        deposit = _parse_inr(dep_m.group(1), dep_m.group(2))

    multiple = round(deposit / rent, 2) if (rent and deposit and rent > 0) else None
    return {"rent_inr": rent, "deposit_inr": deposit, "deposit_multiple": multiple}


def calculate_stamp_duty(
    state: str,
    rent_inr: int,
    deposit_inr: int = 0,
    months: int = 11,
    data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    data = data or load_data()
    sd = data["stamp_duty"]["states"].get(state)
    if not sd:
        return {"state": state, "error": "Unsupported state"}

    reg_required = months > sd["registration_mandatory_above_months"] or state == "Tamil Nadu"
    if state == "Maharashtra":
        rate = sd["total_rent_plus_deposit_rate_pct"] if months <= 60 else sd["over_60_months_rate_pct"]
        base = (rent_inr * months) + deposit_inr
        duty = max(sd["min_stamp_inr"], round(base * (rate / 100.0)))
    elif months <= sd["short_term_max_months"]:
        duty = sd["short_term_flat_inr"]
    else:
        years = max(1.0, months / 12.0)
        avg_annual_rent = rent_inr * 12
        duty = max(sd["min_stamp_inr"], round(avg_annual_rent * years * (sd["long_term_rate_pct_annual_rent"] / 100.0)))

    return {
        "state": state,
        "months": months,
        "estimated_stamp_duty_inr": duty,
        "registration_mandatory": reg_required,
        "e_stamp_portal": sd["e_stamp_portal"],
        "note": sd["note"],
    }


def lint_lease(
    text: str,
    *,
    state: str = "Karnataka",
    city: str | None = "Bengaluru",
    rent_inr: int | None = None,
    months: int = 11,
    data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    data = data or load_data()
    metrics = extract_listing_metrics(text)
    effective_rent = rent_inr if rent_inr is not None else metrics["rent_inr"]
    tax = data["stamp_duty"]["tax_thresholds"]
    findings: list[dict[str, Any]] = []

    for rule in data["lint_rules"]["lease_rules"]:
        if rule["id"] == "LL008" and effective_rent is not None and effective_rent <= tax["hra_pan_monthly_inr"]:
            continue
        m = re.search(rule["pattern"], text, flags=re.DOTALL)
        matched = bool(m)
        triggered = (not matched) if rule.get("invert") else matched
        if triggered:
            findings.append(
                {
                    "id": rule["id"],
                    "severity": rule["severity"],
                    "title": rule["title"],
                    "why": rule["why"],
                    "counter_clause": rule["counter_clause"],
                    "match": m.group(0).strip() if m else None,
                }
            )

    # Threshold-aware Section 194-IB 2% TDS rule
    if effective_rent is not None and effective_rent > tax["tds_194ib_monthly_inr"]:
        findings.append(
            {
                "id": "LL010",
                "severity": "WARN",
                "title": f"Section 194-IB: Deduct {tax['tds_194ib_rate_pct']}% TDS on Rent",
                "why": f"Monthly rent INR {effective_rent:,} exceeds INR {tax['tds_194ib_monthly_inr']:,}/mo. {tax['tds_effective_note']}",
                "counter_clause": "Include Landlord PAN and note that 2% TDS under Section 194-IB will be deducted and deposited via Form 26QC.",
                "match": f"rent={effective_rent}",
                "source_url": tax["source_url"],
            }
        )

    # State-conditional deposit check
    st_rule = data["state_rules"]["states"].get(state)
    city_bm = next((c for c in data["city_benchmarks"]["cities"] if c["city"].lower() == (city or "").lower()), None)
    mult = metrics["deposit_multiple"]
    if mult is not None and st_rule:
        cap = st_rule["deposit_cap_residential_months"]
        if cap is not None and mult > cap:
            findings.append(
                {
                    "id": "LL014",
                    "severity": "ERROR",
                    "title": f"Deposit ({mult}x) Exceeds {state} Statutory Cap ({cap}x)",
                    "why": st_rule["deposit_cap_note"],
                    "counter_clause": f"Cap residential security deposit at {cap} months' rent per {state} tenancy law.",
                    "match": f"{metrics['deposit_inr']} / {metrics['rent_inr']}",
                    "source_url": st_rule["source_url"],
                }
            )
        elif city_bm and mult > city_bm["deposit_norm_mid"] * 1.5:
            findings.append(
                {
                    "id": "LL014",
                    "severity": "WARN",
                    "title": f"Deposit ({mult}x) Above {city_bm['city']} Market Norm ({city_bm['deposit_norm_months']}x)",
                    "why": f"Market norm is {city_bm['deposit_norm_months']} months; MTA 2021 recommends 2 months.",
                    "counter_clause": f"Negotiate deposit closer to {city_bm['deposit_norm_mid']} months or lower.",
                    "match": f"{metrics['deposit_inr']} / {metrics['rent_inr']}",
                    "source_url": city_bm["source_url"],
                }
            )

    escalations = []
    finding_ids = {f["id"] for f in findings}
    if finding_ids & {"LL001", "LL003", "LL004"}:
        escalations.append(next(p for p in data["escalation_paths"]["paths"] if p["trigger"] == "deposit_withheld"))
    if "LL013" in finding_ids:
        escalations.append(next(p for p in data["escalation_paths"]["paths"] if p["trigger"] == "essential_services_cutoff"))

    stamp = calculate_stamp_duty(state, effective_rent or 0, metrics["deposit_inr"] or 0, months, data=data) if effective_rent else None
    errors = sum(1 for f in findings if f["severity"] == "ERROR")
    warns = sum(1 for f in findings if f["severity"] == "WARN")
    return {
        "state": state,
        "city": city,
        "metrics": metrics,
        "stamp_duty": stamp,
        "errors": errors,
        "warnings": warns,
        "findings": findings,
        "escalation_paths": escalations,
    }


def lint_listing(
    text: str,
    *,
    state: str = "Karnataka",
    city: str | None = "Bengaluru",
    data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    data = data or load_data()
    metrics = extract_listing_metrics(text)
    findings: list[dict[str, Any]] = []

    for rule in data["scam_patterns"]["stages"]:
        m = re.search(rule["pattern"], text, flags=re.DOTALL)
        if m:
            findings.append(
                {
                    "id": rule["id"],
                    "stage": rule["stage"],
                    "severity": rule["severity"],
                    "title": rule["title"],
                    "why": rule["why"],
                    "citation": rule["citation"],
                    "action": rule["action"],
                    "match": m.group(0).strip(),
                }
            )

    mult = metrics["deposit_multiple"]
    st_rule = data["state_rules"]["states"].get(state)
    city_bm = next((c for c in data["city_benchmarks"]["cities"] if c["city"].lower() == (city or "").lower()), None)
    if mult is not None:
        cap = st_rule["deposit_cap_residential_months"] if st_rule else None
        if cap is not None and mult > cap:
            findings.append(
                {
                    "id": "SC005",
                    "stage": "agreement",
                    "severity": "ERROR",
                    "title": f"Deposit ({mult}x) Exceeds {state} Cap ({cap}x)",
                    "why": st_rule["deposit_cap_note"],
                    "citation": st_rule["source_url"],
                    "action": f"Negotiate down to <= {cap} months or cite {state} tenancy rules.",
                    "match": f"{metrics['deposit_inr']} / {metrics['rent_inr']}",
                }
            )
        elif mult > 6.0:
            norm = city_bm["deposit_norm_months"] if city_bm else "2-6"
            findings.append(
                {
                    "id": "SC005",
                    "stage": "agreement",
                    "severity": "WARN",
                    "title": f"High Deposit Multiple ({mult}x)",
                    "why": f"City norm is {norm} months; Model Tenancy Act 2021 recommends 2 months.",
                    "citation": data["state_rules"]["model_tenancy_act_2021"]["source_url"],
                    "action": "Negotiate deposit before paying any token.",
                    "match": f"{metrics['deposit_inr']} / {metrics['rent_inr']}",
                }
            )

    errors = sum(1 for f in findings if f["severity"] == "ERROR")
    return {"state": state, "city": city, "metrics": metrics, "errors": errors, "findings": findings}


def default_adapters() -> list[Any]:
    return [MagicbricksAdapter(), Acres99Adapter(), NoBrokerAdapter(), HousingAdapter()]


def main() -> None:
    parser = argparse.ArgumentParser(description="Lint Indian rental agreements and listings.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--lease", type=Path, help="Path to rental agreement text file")
    group.add_argument("--listing", type=Path, help="Path to listing / Telegram post text file")
    parser.add_argument("--state", default="Karnataka", help="State name (e.g., Karnataka, Maharashtra, Uttar Pradesh)")
    parser.add_argument("--city", default="Bengaluru", help="City name (e.g., Bengaluru, Mumbai, Delhi)")
    parser.add_argument("--locality", default="", help="Locality for opt-in --live-listings enrichment")
    parser.add_argument("--budget", type=int, default=None, help="Optional monthly rent budget (INR)")
    parser.add_argument("--months", type=int, default=11, help="Lease duration in months for stamp duty")
    parser.add_argument(
        "--live-listings",
        action="store_true",
        help="Opt-in best-effort live portal check (falls back to static benchmarks on failure)",
    )
    args = parser.parse_args()

    data = load_data()
    if args.lease:
        res = lint_lease(
            args.lease.read_text(encoding="utf-8"),
            state=args.state,
            city=args.city,
            months=args.months,
            data=data,
        )
    else:
        res = lint_listing(
            args.listing.read_text(encoding="utf-8"),
            state=args.state,
            city=args.city,
            data=data,
        )
        res["pg_benchmark"] = data["pg_rents"]["cities"].get(args.city)
        if args.live_listings:
            live = run_adapters(default_adapters(), args.city, args.locality or args.city, args.budget)
            res["live_listings"] = live
            if live.get("warning"):
                print(live["warning"], file=sys.stderr)

    print(json.dumps(res, indent=2))
    if res["errors"] > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()

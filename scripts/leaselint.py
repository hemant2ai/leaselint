"""Zero-dependency CLI & library to lint Indian rental leases and listings."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
RULES_PATH = ROOT / "data" / "lint_rules.json"


def load_rules(path: Path = RULES_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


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


def lint_lease(text: str, rules: dict[str, Any] | None = None) -> dict[str, Any]:
    rules = rules or load_rules()
    findings: list[dict[str, Any]] = []
    for rule in rules["lease_rules"]:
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
    errors = sum(1 for f in findings if f["severity"] == "ERROR")
    warns = sum(1 for f in findings if f["severity"] == "WARN")
    return {"errors": errors, "warnings": warns, "findings": findings}


def lint_listing(text: str, rules: dict[str, Any] | None = None) -> dict[str, Any]:
    rules = rules or load_rules()
    metrics = extract_listing_metrics(text)
    findings: list[dict[str, Any]] = []

    for rule in rules["scam_rules"]:
        m = re.search(rule["pattern"], text, flags=re.DOTALL)
        if m:
            findings.append(
                {
                    "id": rule["id"],
                    "severity": rule["severity"],
                    "title": rule["title"],
                    "why": rule["why"],
                    "match": m.group(0).strip(),
                }
            )

    mult = metrics["deposit_multiple"]
    if mult is not None and mult > 6.0:
        findings.append(
            {
                "id": "SC004",
                "severity": "WARN",
                "title": f"High Deposit-to-Rent Multiple ({mult}x)",
                "why": "Deposit exceeds 6x monthly rent (Model Tenancy Act recommends 2x).",
                "match": f"{metrics['deposit_inr']} / {metrics['rent_inr']}",
            }
        )

    errors = sum(1 for f in findings if f["severity"] == "ERROR")
    return {"metrics": metrics, "errors": errors, "findings": findings}


def main() -> None:
    parser = argparse.ArgumentParser(description="Lint Indian rental agreements and listings.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--lease", type=Path, help="Path to rental agreement text file")
    group.add_argument("--listing", type=Path, help="Path to listing / Telegram post text file")
    args = parser.parse_args()

    if args.lease:
        res = lint_lease(args.lease.read_text(encoding="utf-8"))
    else:
        res = lint_listing(args.listing.read_text(encoding="utf-8"))

    print(json.dumps(res, indent=2))
    if res["errors"] > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()

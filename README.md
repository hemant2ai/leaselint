# leaselint — India-Specific Tenant Lease Linter & Rental Scam Detector

**`leaselint` lints Indian rental agreements, NoBroker/Telegram listings, and move-in conditions 100% locally—zero logins, zero scraping, and zero document uploads.**

> **Positioning:** Unlike US-focused lease reviewers or enterprise lease-abstraction SaaS, `leaselint` is built specifically for **Indian tenants** (11-month agreements, HRA PAN rules, painting deductions, and local deposit/water-tanker norms).
> **Rules & City Benchmarks Last Reviewed:** `2026-12-12` — powered by a structured, citable `data/` layer:
> - [`data/state_rules.json`](data/state_rules.json) (Model Tenancy Act 2021 adoption, deposit caps, Rent Authority tiers)
> - [`data/stamp_duty.json`](data/stamp_duty.json) (per-state stamp duty + registration rules + Section 194-IB 2% TDS > INR 50k/mo)
> - [`data/city_benchmarks.json`](data/city_benchmarks.json) (deposit norms, rental yields, YoY trends)
> - [`data/scam_patterns.json`](data/scam_patterns.json) (pre-visit / token / agreement scam stages with citations)
> - [`data/escalation_paths.json`](data/escalation_paths.json) (trigger -> authority -> fee -> portal)

---

## Why `leaselint`?
1. **Predatory Lease Clauses:** Flags automatic 1-month painting deductions (`LL001`), asymmetric lock-ins (`LL002`), deposit forfeiture (`LL003`), >10% annual hikes (`LL005`), unannounced landlord entry (`LL006`), and missing Landlord PAN for HRA (`LL008`)—with copy-ready counter-clauses.
2. **Listing & Telegram Scam Detection:** Paste any NoBroker, MagicBricks, or Telegram *Flat & Flatmates* post to extract Rent, Deposit Multiple, and catch advance gate-pass/token scams (`SC001`) or impersonation scripts (`SC002`).
3. **Move-In Evidence PDF:** 15-point flat inspection checklist that generates a timestamped PDF locally in the browser to protect your security deposit on move-out.
4. **City & Tenancy Benchmarks:** Model Tenancy Act (2021) rules vs. Bengaluru, Mumbai, Delhi NCR, Pune, Hyderabad, and Chennai deposit norms, water/seepage risks, and State RERA links.

---

## Quick Start

### Web Portal (GitHub Pages / Local)
```bash
python -m http.server 8080
```
Open **http://localhost:8080**.

### Python CLI (Zero Dependencies) & Worked Example
```bash
# Lint the worked Bengaluru sample lease
python scripts/leaselint.py --lease examples/sample_bengaluru_lease.txt

# Check a pasted listing or Telegram message
python scripts/leaselint.py --listing path/to/listing.txt --city Bengaluru

# Opt-in best-effort live portal check (falls back silently to static benchmarks on block/timeout)
python scripts/leaselint.py --listing path/to/listing.txt --city Bengaluru --locality Indiranagar --live-listings
```
See [examples/README.md](examples/README.md) for the exact rule-by-rule breakdown of what fires and why.

### Three-Tier Listing Data Architecture
1. **Tier 1 (Default, Offline):** Cited static benchmarks in [`data/city_benchmarks.json`](data/city_benchmarks.json) and [`data/pg_rents.json`](data/pg_rents.json). Never breaks.
2. **Tier 2 (Opt-In, Best-Effort):** Pluggable adapters in [`scrapers/`](scrapers/base.py) (`magicbricks`, `99acres`, `nobroker`, `housing`) returning explicit `status` codes (`ok`, `empty`, `parse_error`, `captcha`, `timeout`, `disabled`). Empty or blocked responses are never treated as market signals.

### Run Tests
```bash
python -m unittest discover -s tests -v
```

---

## Disclaimer
`leaselint` is an open-source informational checklist and static pattern linter—it is **not** legal advice. **A flagged clause is a prompt to negotiate or seek legal review—it is not a determination that the clause is unenforceable.** Deposit caps vary by state and adoption of the Model Tenancy Act. Always review agreements with a qualified legal professional.

## License
[MIT](LICENSE)

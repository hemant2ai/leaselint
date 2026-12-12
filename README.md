# leaselint — India-Specific Tenant Lease Linter & Rental Scam Detector

**`leaselint` lints Indian rental agreements, NoBroker/Telegram listings, and move-in conditions 100% locally—zero logins, zero scraping, and zero document uploads.**

> **Positioning:** Unlike US-focused lease reviewers or enterprise lease-abstraction SaaS, `leaselint` is built specifically for **Indian tenants** (11-month agreements, HRA PAN rules, painting deductions, and local deposit/water-tanker norms).
> **Rules & City Benchmarks Last Reviewed:** `2026-12-12` (see [`data/lint_rules.json`](data/lint_rules.json) and [`data/city_rules.json`](data/city_rules.json)).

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
python scripts/leaselint.py --listing path/to/listing.txt
```
See [examples/README.md](examples/README.md) for the exact rule-by-rule breakdown of what fires and why.

### Run Tests
```bash
python -m unittest discover -s tests -v
```

---

## Disclaimer
`leaselint` is an open-source informational checklist and static pattern linter—it is **not** legal advice. **A flagged clause is a prompt to negotiate or seek legal review—it is not a determination that the clause is unenforceable.** Deposit caps vary by state and adoption of the Model Tenancy Act. Always review agreements with a qualified legal professional.

## License
[MIT](LICENSE)

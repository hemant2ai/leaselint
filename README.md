# leaselint — Local-First Indian Rental Lease Linter & Deposit Shield

**`leaselint` lints Indian rental agreements, NoBroker/Telegram listings, and move-in conditions 100% locally—zero logins, zero scraping, and zero document uploads.**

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

### Python CLI (Zero Dependencies)
```bash
# Lint a rental agreement
python scripts/leaselint.py --lease path/to/agreement.txt

# Check a pasted listing or Telegram message
python scripts/leaselint.py --listing path/to/listing.txt
```

### Run Tests
```bash
python -m unittest discover -s tests -v
```

---

## Disclaimer
`leaselint` is an open-source informational checklist and static pattern linter—it is **not** legal advice. Always review agreements with a qualified legal professional.

## License
[MIT](LICENSE)

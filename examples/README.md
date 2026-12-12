# Worked Example: Sample Bengaluru 11-Month Lease

Run the CLI on [sample_bengaluru_lease.txt](sample_bengaluru_lease.txt):

```bash
python scripts/leaselint.py --lease examples/sample_bengaluru_lease.txt
```

### Rules That Fire
- **`LL001` (ERROR):** Matches *"repainting charge of 1 month shall be deducted from the security deposit"*.
- **`LL002` (ERROR):** Matches asymmetric lock-in (*tenant must pay remaining months... while the landlord may terminate on 1 month notice*).
- **`LL004` (WARN):** Matches *"refunded within 60 days"*.
- **`LL005` (WARN):** Matches *"increased by 12%"*.
- **`LL006` (WARN):** Matches *"inspect the flat at any time without prior notice"*.
- **`LL008` (INFO):** Fires because no Landlord PAN is present (needed for HRA since annual rent > INR 1,00,000).
- **`LL009` (WARN):** Matches *"agent maintenance fee"*.

### Rules That Do Not Fire
- **`LL003`:** No blanket "forfeit entire security deposit" phrasing.
- **`LL007`:** No blanket "all repairs borne by tenant" clause.

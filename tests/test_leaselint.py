import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import leaselint  # noqa: E402
from scrapers.base import AdapterResult, BaseAdapter, Listing, run_adapters  # noqa: E402


class TestLeaseLint(unittest.TestCase):
    def test_structured_data_files_valid(self) -> None:
        data = leaselint.load_data()
        for key in ("state_rules", "stamp_duty", "city_benchmarks", "pg_rents", "scam_patterns", "escalation_paths"):
            self.assertIn("last_updated", data[key])
        self.assertGreaterEqual(len(data["pg_rents"]["cities"]), 6)
        self.assertIn("last_reviewed", data["lint_rules"])
        self.assertGreaterEqual(len(data["state_rules"]["states"]), 6)
        self.assertGreaterEqual(len(data["city_benchmarks"]["cities"]), 6)
        self.assertGreaterEqual(len(data["scam_patterns"]["stages"]), 4)
        self.assertGreaterEqual(len(data["escalation_paths"]["paths"]), 3)
        pins_doc = json.loads((ROOT / "data" / "locality_pins.json").read_text(encoding="utf-8"))
        self.assertIn("last_updated", pins_doc)
        self.assertGreaterEqual(len(pins_doc["pins"]), 30)
        delhi_pins = [p for p in pins_doc["pins"] if p["city"] == "Delhi"]
        self.assertGreaterEqual(len(delhi_pins), 6)

    def test_predatory_lease_triggers_errors_and_escalations(self) -> None:
        bad_lease = """
        Monthly Rent: INR 55,000
        Security Deposit: INR 3,30,000
        1. Customary repainting charge of 1 month shall be deducted from the security deposit.
        2. Lock-in period of 6 months: tenant must pay remaining months if vacating, while landlord may terminate on 1 month notice.
        3. Annual rent shall be increased by 15% on renewal.
        4. Landlord may enter and inspect the flat at any time without prior notice.
        5. Landlord may disconnect water and electricity on default.
        """
        res = leaselint.lint_lease(bad_lease, state="Uttar Pradesh", city="Noida")
        ids = {f["id"] for f in res["findings"]}
        self.assertIn("LL001", ids)
        self.assertIn("LL002", ids)
        self.assertIn("LL005", ids)
        self.assertIn("LL006", ids)
        self.assertIn("LL008", ids)   # missing PAN (>8333/mo)
        self.assertIn("LL010", ids)   # Section 194-IB 2% TDS (>50k/mo)
        self.assertIn("LL013", ids)   # essential services cutoff
        self.assertIn("LL014", ids)   # 6x deposit exceeds UP 2x cap
        self.assertEqual(len(res["escalation_paths"]), 2)

    def test_low_rent_skips_pan_and_tds(self) -> None:
        low_lease = """
        Monthly Rent: INR 7,500
        Security Deposit: INR 15,000
        Normal wear and tear is excluded. Lock-in is strictly mutual.
        """
        res = leaselint.lint_lease(low_lease, state="Uttar Pradesh", city="Noida")
        ids = {f["id"] for f in res["findings"]}
        self.assertNotIn("LL008", ids)
        self.assertNotIn("LL010", ids)
        self.assertEqual(res["errors"], 0)

    def test_stamp_duty_calculator(self) -> None:
        ka_11 = leaselint.calculate_stamp_duty("Karnataka", 30_000, 150_000, 11)
        self.assertEqual(ka_11["estimated_stamp_duty_inr"], 200)
        self.assertFalse(ka_11["registration_mandatory"])

        ka_12 = leaselint.calculate_stamp_duty("Karnataka", 30_000, 150_000, 12)
        self.assertEqual(ka_12["estimated_stamp_duty_inr"], 3600)
        self.assertTrue(ka_12["registration_mandatory"])

    def test_listing_scam_and_deposit_multiple(self) -> None:
        scam_post = """
        2BHK in Indiranagar! Rent: 25k, Deposit: 2.5L.
        Owner is army officer posted abroad, urgent transfer.
        Pay Rs 2000 gate-pass refundable visit fee before viewing.
        """
        res = leaselint.lint_listing(scam_post, state="Karnataka", city="Bengaluru")
        self.assertEqual(res["metrics"]["rent_inr"], 25_000)
        self.assertEqual(res["metrics"]["deposit_inr"], 250_000)
        self.assertEqual(res["metrics"]["deposit_multiple"], 10.0)
        ids = {f["id"] for f in res["findings"]}
        self.assertIn("SC001", ids)
        self.assertIn("SC002", ids)
        self.assertIn("SC005", ids)

    def test_cli_exit_code(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "lease.txt"
            p.write_text("Full painting cost will be deducted from the security deposit.", encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(ROOT / "scripts" / "leaselint.py"), "--lease", str(p)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 1)
            out = json.loads(proc.stdout)
            self.assertGreaterEqual(out["errors"], 1)

    def test_pluggable_adapters_fallback_and_union(self) -> None:
        class FailingAdapter(BaseAdapter):
            def __init__(self, name: str, status: str) -> None:
                self.name = name
                self._status = status

            def fetch(self, city: str, locality: str, budget: int | None = None, *, timeout_s: float = 5.0) -> AdapterResult:
                if self._status == "raise":
                    raise TimeoutError("timed out")
                return AdapterResult(self.name, self._status, [], "blocked")  # type: ignore[arg-type]

        class OkAdapter(BaseAdapter):
            def __init__(self, name: str, rents: list[int]) -> None:
                self.name = name
                self._rents = rents

            def fetch(self, city: str, locality: str, budget: int | None = None, *, timeout_s: float = 5.0) -> AdapterResult:
                items = [
                    Listing(self.name, r, None, "2BHK", "semi", locality, "https://example.com", "2026-12-12T00:00:00Z")
                    for r in self._rents
                ]
                return AdapterResult(self.name, "ok", items)

        fallback = run_adapters(
            [FailingAdapter("mb", "captcha"), FailingAdapter("99a", "empty"), FailingAdapter("nb", "raise")],
            "Bengaluru",
            "Indiranagar",
        )
        self.assertFalse(fallback["available"])
        self.assertIsNone(fallback["median_rent_inr"])
        self.assertIn("static benchmarks", fallback["warning"])

        union = run_adapters(
            [FailingAdapter("mb", "captcha"), OkAdapter("nb", [28000, 32000]), OkAdapter("hs", [36000])],
            "Bengaluru",
            "Indiranagar",
        )
        self.assertTrue(union["available"])
        self.assertEqual(union["median_rent_inr"], 32000)
        self.assertEqual(len(union["listings"]), 3)


if __name__ == "__main__":
    unittest.main()

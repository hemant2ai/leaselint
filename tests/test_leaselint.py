import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import leaselint  # noqa: E402


class TestLeaseLint(unittest.TestCase):
    def test_rules_and_city_data_valid(self) -> None:
        rules = json.loads((ROOT / "data" / "lint_rules.json").read_text(encoding="utf-8"))
        cities = json.loads((ROOT / "data" / "city_rules.json").read_text(encoding="utf-8"))
        self.assertIn("last_reviewed", rules)
        self.assertIn("last_reviewed", cities)
        self.assertGreaterEqual(len(rules["lease_rules"]), 9)
        self.assertGreaterEqual(len(rules["scam_rules"]), 3)
        self.assertGreaterEqual(len(cities["cities"]), 6)

    def test_predatory_lease_triggers_errors(self) -> None:
        bad_lease = """
        1. Painting and deep-cleaning charges of 1 month shall be deducted from the security deposit.
        2. Lock-in period of 6 months: tenant must pay remaining months if vacating, while landlord may terminate on 1 month notice.
        3. Annual rent shall be increased by 15% on renewal.
        4. Landlord may enter and inspect the flat at any time without prior notice.
        """
        res = leaselint.lint_lease(bad_lease)
        ids = {f["id"] for f in res["findings"]}
        self.assertIn("LL001", ids)
        self.assertIn("LL002", ids)
        self.assertIn("LL005", ids)
        self.assertIn("LL006", ids)
        self.assertIn("LL008", ids)  # missing PAN
        self.assertGreaterEqual(res["errors"], 2)

        sample_res = leaselint.lint_lease((ROOT / "examples" / "sample_bengaluru_lease.txt").read_text(encoding="utf-8"))
        sample_ids = {f["id"] for f in sample_res["findings"]}
        self.assertIn("LL001", sample_ids)
        self.assertIn("LL009", sample_ids)

    def test_clean_lease_has_zero_errors(self) -> None:
        good_lease = """
        Lessor PAN: ABCDE1234F.
        Security deposit of INR 50,000 shall be refunded on key handover.
        Normal wear and tear is excluded. Lock-in is strictly mutual for 6 months.
        Renewal hike capped at 5%.
        """
        res = leaselint.lint_lease(good_lease)
        self.assertEqual(res["errors"], 0)
        self.assertEqual(res["warnings"], 0)

    def test_listing_scam_and_deposit_multiple(self) -> None:
        scam_post = """
        2BHK in Indiranagar! Rent: 25k, Deposit: 2.5L.
        Owner is army officer posted abroad, urgent transfer.
        Pay Rs 2000 gate-pass refundable visit fee before viewing.
        """
        res = leaselint.lint_listing(scam_post)
        self.assertEqual(res["metrics"]["rent_inr"], 25_000)
        self.assertEqual(res["metrics"]["deposit_inr"], 250_000)
        self.assertEqual(res["metrics"]["deposit_multiple"], 10.0)
        ids = {f["id"] for f in res["findings"]}
        self.assertIn("SC001", ids)
        self.assertIn("SC002", ids)
        self.assertIn("SC004", ids)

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


if __name__ == "__main__":
    unittest.main()

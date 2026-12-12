"""Opt-in NoBroker owner-direct rental adapter (best-effort, single-query)."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from scrapers.base import AdapterResult, BaseAdapter, Listing

_USER_AGENT = "leaselint/0.1 (+https://github.com/hemant2ai/leaselint; personal-benchmark)"


class NoBrokerAdapter(BaseAdapter):
    name = "nobroker"

    def fetch(
        self,
        city: str,
        locality: str,
        budget: int | None = None,
        *,
        timeout_s: float = 5.0,
    ) -> AdapterResult:
        params = urllib.parse.urlencode({"city": city.lower(), "locality": locality})
        url = f"https://www.nobroker.in/api/v3/multi/property/RENT/filter?{params}"
        req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                raw = resp.read(250_000).decode("utf-8", errors="ignore")
        except TimeoutError as exc:
            return AdapterResult(self.name, "timeout", [], str(exc))
        except urllib.error.HTTPError as exc:
            status = "captcha" if exc.code in (401, 403, 429) else "parse_error"
            return AdapterResult(self.name, status, [], f"HTTP {exc.code}")
        except Exception as exc:
            return AdapterResult(self.name, "timeout", [], str(exc))

        try:
            doc = json.loads(raw)
        except json.JSONDecodeError:
            return AdapterResult(self.name, "parse_error", [], "Non-JSON response")

        items = doc.get("data") or []
        now = datetime.now(timezone.utc).isoformat()
        listings: list[Listing] = []
        for item in items[:10]:
            rent = int(item.get("rent") or 0)
            if rent <= 0 or (budget and rent > budget * 2):
                continue
            listings.append(
                Listing(
                    source=self.name,
                    rent=rent,
                    deposit=int(item["deposit"]) if item.get("deposit") else None,
                    bhk_or_sharing=str(item.get("typeDesc") or "flat"),
                    furnishing=str(item.get("furnishingDesc") or "unknown"),
                    locality=str(item.get("locality") or locality),
                    url="https://www.nobroker.in" + str(item.get("detailUrl") or ""),
                    scraped_at=now,
                )
            )

        if not listings:
            return AdapterResult(self.name, "empty", [], "No listings in response")
        return AdapterResult(self.name, "ok", listings)

"""Opt-in Magicbricks rental adapter (best-effort, single-query)."""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from scrapers.base import AdapterResult, BaseAdapter, Listing

_USER_AGENT = "leaselint/0.1 (+https://github.com/hemant2ai/leaselint; personal-benchmark)"


class MagicbricksAdapter(BaseAdapter):
    name = "magicbricks"

    def fetch(
        self,
        city: str,
        locality: str,
        budget: int | None = None,
        *,
        timeout_s: float = 5.0,
    ) -> AdapterResult:
        q_city = urllib.parse.quote(city.lower().replace(" ", "-"))
        q_loc = urllib.parse.quote(locality.lower().replace(" ", "-"))
        url = f"https://www.magicbricks.com/property-for-rent/residential-real-estate?proptype=Multistorey-Apartment,Builder-Floor-Apartment&cityName={q_city}&Locality={q_loc}"
        req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                html = resp.read(250_000).decode("utf-8", errors="ignore")
        except TimeoutError as exc:
            return AdapterResult(self.name, "timeout", [], str(exc))
        except urllib.error.HTTPError as exc:
            status = "captcha" if exc.code in (403, 429) else "parse_error"
            return AdapterResult(self.name, status, [], f"HTTP {exc.code}")
        except Exception as exc:
            return AdapterResult(self.name, "timeout", [], str(exc))

        if "captcha" in html.lower() or "cf-browser-verification" in html.lower():
            return AdapterResult(self.name, "captcha", [], "Anti-bot challenge detected")

        listings: list[Listing] = []
        now = datetime.now(timezone.utc).isoformat()
        for m in re.finditer(r'"price"\s*:\s*"?(\d{4,6})"?', html):
            rent = int(m.group(1))
            if budget and rent > budget * 2:
                continue
            listings.append(
                Listing(
                    source=self.name,
                    rent=rent,
                    deposit=None,
                    bhk_or_sharing="flat",
                    furnishing="unknown",
                    locality=locality,
                    url=url,
                    scraped_at=now,
                )
            )
            if len(listings) >= 10:
                break

        if not listings:
            return AdapterResult(self.name, "empty", [], "No rental prices matched in response")
        return AdapterResult(self.name, "ok", listings)

"""Base interface and fail-safe router for opt-in rental listing adapters."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from statistics import median
from typing import Any, Literal

AdapterStatus = Literal["ok", "empty", "parse_error", "captcha", "timeout", "disabled"]


@dataclass(slots=True)
class Listing:
    source: str
    rent: int
    deposit: int | None
    bhk_or_sharing: str
    furnishing: str
    locality: str
    url: str
    scraped_at: str


@dataclass(slots=True)
class AdapterResult:
    source: str
    status: AdapterStatus
    listings: list[Listing]
    error: str | None = None


class BaseAdapter(ABC):
    name: str = "base"
    enabled: bool = True

    @abstractmethod
    def fetch(
        self,
        city: str,
        locality: str,
        budget: int | None = None,
        *,
        timeout_s: float = 5.0,
    ) -> AdapterResult:
        """Fetch normalized listings for a single query. Must never raise on network/DOM failure."""


def run_adapters(
    adapters: list[BaseAdapter],
    city: str,
    locality: str,
    budget: int | None = None,
    *,
    timeout_s: float = 5.0,
) -> dict[str, Any]:
    """Run enabled adapters, isolate failures, and compute median only from 'ok' results."""
    statuses: list[dict[str, Any]] = []
    collected: list[Listing] = []

    for adapter in adapters:
        if not adapter.enabled:
            statuses.append({"source": adapter.name, "status": "disabled", "count": 0})
            continue
        try:
            res = adapter.fetch(city, locality, budget, timeout_s=timeout_s)
        except TimeoutError as exc:
            res = AdapterResult(source=adapter.name, status="timeout", listings=[], error=str(exc))
        except Exception as exc:
            res = AdapterResult(source=adapter.name, status="parse_error", listings=[], error=str(exc))

        statuses.append(
            {
                "source": res.source,
                "status": res.status,
                "count": len(res.listings),
                "error": res.error,
            }
        )
        if res.status == "ok" and res.listings:
            collected.extend(res.listings)

    rents = [item.rent for item in collected if item.rent > 0]
    if not rents:
        return {
            "available": False,
            "warning": "Live listing check unavailable; using static benchmarks.",
            "adapter_statuses": statuses,
            "listings": [],
            "median_rent_inr": None,
        }

    return {
        "available": True,
        "warning": None,
        "adapter_statuses": statuses,
        "listings": [asdict(item) for item in collected],
        "median_rent_inr": int(round(median(rents))),
    }

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

BUENOS_AIRES = ZoneInfo("America/Argentina/Buenos_Aires")


def utcnow() -> datetime:
    return datetime.now(UTC)

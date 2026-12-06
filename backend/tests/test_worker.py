from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.worker import ping, procrastinate_app


def test_ping_returns_pong() -> None:
    assert ping() == "pong"


async def test_ping_task_is_executed_by_worker(admin_db: AsyncSession) -> None:
    async with procrastinate_app.open_async():
        job_id = await ping.defer_async()
        await procrastinate_app.run_worker_async(wait=False, install_signal_handlers=False)

    status = await admin_db.scalar(
        text("select status::text from procrastinate_jobs where id = :id"), {"id": job_id}
    )
    assert status == "succeeded"

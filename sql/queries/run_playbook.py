"""Executes and verifies every SQL query in the FleetIQ Analytical Playbook."""

from __future__ import annotations

import os
import time
from pathlib import Path

import psycopg
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
QUERIES_DIR = Path(__file__).resolve().parent
DEFAULT_DB_URL = "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq"


def split_statements(sql_text: str) -> list[str]:
    stmts = []
    for raw in sql_text.split(";"):
        lines = [ln for ln in raw.splitlines() if ln.strip() and not ln.strip().startswith("--")]
        if lines:
            stmts.append("\n".join(lines))
    return stmts


def main() -> None:
    load_dotenv(ROOT_DIR / ".env")
    url = os.getenv("DATABASE_URL", DEFAULT_DB_URL)

    files = sorted(QUERIES_DIR.glob("*.sql"))
    total_q = 0
    with psycopg.connect(url) as conn, conn.cursor() as cur:
        for path in files:
            print(f"\n=== {path.name} ===")
            for idx, stmt in enumerate(split_statements(path.read_text(encoding="utf-8")), start=1):
                t0 = time.perf_counter()
                cur.execute(stmt)
                rows = cur.fetchall()
                ms = (time.perf_counter() - t0) * 1000
                total_q += 1
                print(f"  Query {idx}: {len(rows):>4} rows returned in {ms:6.1f} ms")
                if path.name.startswith("06_") and rows:
                    for plan_line in rows[:4]:
                        print(f"      {plan_line[0]}")
    print(f"\nVerified {total_q} analytical SQL queries successfully.")


if __name__ == "__main__":
    main()

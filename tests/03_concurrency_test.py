"""Sentinel Phase 2 — live concurrency test (READ COMMITTED vs REPEATABLE READ).

This is the runnable version of the Section 7 comments in
sql/03_triggers_audit.sql. It is NOT a simulation: it opens two real
PostgreSQL connections against a test database and races them.

Prerequisites (local test machine):
  * PostgreSQL 16 with a scratch database, e.g. sentinel_test
  * sql/01_schema_rbac.sql and sql/03_triggers_audit.sql loaded into it
  * python3-psycopg2 installed (Ubuntu: sudo apt install python3-psycopg2)
  * a business_permit row with the permit number given below

Run (as the postgres OS user, so peer auth works):
  sudo -u postgres python3 03_concurrency_test.py [PERMIT_NUMBER]

  Default permit number: BP-2026-000001

What it proves:
  TEST 1 — READ COMMITTED (default): two writers update the same permit
  fee. The second writer blocks, then overwrites the first. Final fee
  is the second writer's value and the first writer's change is silently
  lost — but the audit log shows BOTH updates, so nothing is hidden.
  TEST 2 — REPEATABLE READ: the same race. The second writer fails with
  "could not serialize access due to concurrent update" (error 40001)
  and must retry. The first writer's value survives, and the audit log
  shows only the update that actually landed.

Results observed 2026-11-28 (PostgreSQL 16.15, local sentinel_test):
  TEST 1: final fee 2500.00 (A's 2000.00 lost); audit 1500->2000, 2000->2500
  TEST 2: B failed with 40001; final fee 2000.00; audit shows only A
  Re-run after the v2 identity rewrite: identical results.
"""

import sys
import threading
import time

import psycopg2
from psycopg2.extensions import (
    ISOLATION_LEVEL_READ_COMMITTED,
    ISOLATION_LEVEL_REPEATABLE_READ,
)

DSN = "dbname=sentinel_test user=postgres"
PERMIT = sys.argv[1] if len(sys.argv) > 1 else "BP-2026-000001"


def one(sql, args=None):
    conn = psycopg2.connect(DSN)
    try:
        cur = conn.cursor()
        cur.execute(sql, args)
        rows = cur.fetchall() if cur.description else []
        conn.commit()
        return rows
    finally:
        conn.close()


def get_fee():
    return one(
        "SELECT fee_amount FROM public.business_permits WHERE permit_number=%s",
        (PERMIT,),
    )[0][0]


def audit_tail(n=6):
    return one(
        """SELECT audit_id, action_type,
                  old_values->>'fee_amount' AS old_fee,
                  new_values->>'fee_amount' AS new_fee
             FROM public.system_audit_logs
            WHERE table_name='business_permits'
            ORDER BY audit_id DESC LIMIT %s""",
        (n,),
    )


def reset_fee():
    one(
        "UPDATE public.business_permits SET fee_amount=1500.00 WHERE permit_number=%s",
        (PERMIT,),
    )
    print(f"setup: fee reset to {get_fee()}", flush=True)


def run_update_in_thread(conn, fee, result):
    """Runs UPDATE then COMMIT in a thread; records outcome or error."""
    try:
        cur = conn.cursor()
        cur.execute(
            "UPDATE public.business_permits SET fee_amount=%s WHERE permit_number=%s",
            (fee, PERMIT),
        )
        conn.commit()
        result["outcome"] = "committed"
    except Exception as e:  # noqa: BLE001 - we want the exact DB error text
        result["outcome"] = f"ERROR: {e}"
        try:
            conn.rollback()
        except Exception:
            pass
    finally:
        try:
            conn.close()
        except Exception:
            pass


# ---------------------------------------------------------------- Test 1
print("=== TEST 1: READ COMMITTED (default) - lost update expected ===", flush=True)
reset_fee()
conn_a = psycopg2.connect(DSN)
conn_a.set_isolation_level(ISOLATION_LEVEL_READ_COMMITTED)
cur_a = conn_a.cursor()
cur_a.execute(
    "UPDATE public.business_permits SET fee_amount=2000.00 WHERE permit_number=%s",
    (PERMIT,),
)
print("A: UPDATE fee=2000.00 done, NOT committed yet", flush=True)

conn_b = psycopg2.connect(DSN)
conn_b.set_isolation_level(ISOLATION_LEVEL_READ_COMMITTED)
res_b = {}
t_b = threading.Thread(target=run_update_in_thread, args=(conn_b, 2500.00, res_b))
t_b.start()
time.sleep(1.5)
print(f"B: UPDATE fee=2500.00 still blocked after 1.5s: {t_b.is_alive()} (expected True)", flush=True)
conn_a.commit()
conn_a.close()
print("A: COMMITTED", flush=True)
t_b.join(timeout=10)
print(f"B: finished, outcome: {res_b.get('outcome')}", flush=True)
print(f"TEST 1 final fee: {get_fee()} (expected 2500.00 - A's 2000.00 silently lost)", flush=True)
print("TEST 1 audit tail (newest first):", flush=True)
for row in audit_tail(4):
    print("  ", row, flush=True)

# ---------------------------------------------------------------- Test 2
print("", flush=True)
print("=== TEST 2: REPEATABLE READ - second writer must fail with 40001 ===", flush=True)
reset_fee()
conn_a = psycopg2.connect(DSN)
conn_a.set_isolation_level(ISOLATION_LEVEL_REPEATABLE_READ)
cur_a = conn_a.cursor()
cur_a.execute(
    "UPDATE public.business_permits SET fee_amount=2000.00 WHERE permit_number=%s",
    (PERMIT,),
)
print("A: UPDATE fee=2000.00 done under REPEATABLE READ, NOT committed yet", flush=True)

conn_b = psycopg2.connect(DSN)
conn_b.set_isolation_level(ISOLATION_LEVEL_REPEATABLE_READ)
res_b = {}
t_b = threading.Thread(target=run_update_in_thread, args=(conn_b, 2500.00, res_b))
t_b.start()
time.sleep(1.5)
print(f"B: UPDATE fee=2500.00 still blocked after 1.5s: {t_b.is_alive()} (expected True)", flush=True)
conn_a.commit()
conn_a.close()
print("A: COMMITTED", flush=True)
t_b.join(timeout=10)
print(f"B: finished, outcome: {res_b.get('outcome')}", flush=True)
print(f"TEST 2 final fee: {get_fee()} (expected 2000.00 - no silent overwrite)", flush=True)
print("TEST 2 audit tail (newest first):", flush=True)
for row in audit_tail(4):
    print("  ", row, flush=True)

print("", flush=True)
print("CONCURRENCY TEST DONE", flush=True)

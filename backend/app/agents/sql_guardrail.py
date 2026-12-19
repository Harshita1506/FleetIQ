"""Strict AST-Validated Read-Only SQL Guardrail for the LangGraph AI SQL Tool.

Defense-in-depth layers:
  1. sqlglot PostgreSQL AST parsing — permits strictly a single SELECT/WITH/UNION query.
  2. Denylist of mutating/DDL/procedural tokens & expressions.
  3. Schema/table allowlist — blocks app.*, pg_catalog, pg_roles, information_schema, etc.
  4. Role-aware AST financial isolation — blocks `analyst` (and any non-privileged role,
     failing closed) from accessing ops.operating_costs, financial columns across aliases,
     joins, CTEs, nested subqueries, predicates, and unsafe wildcard expansions (`SELECT *`).
  5. Automatic LIMIT enforcement (<= 100 rows).
  6. Execution strictly over the dedicated `fleetiq_readonly` database pool (5s statement_timeout).
"""

from __future__ import annotations

import re
from typing import Any

import sqlglot
from sqlglot import exp

from backend.app.core.db import get_readonly_db

ALLOWED_SCHEMAS = {"ops", "analytics", "ml"}
PRIVILEGED_FINANCIAL_ROLES = {"admin", "ops_manager"}

FORBIDDEN_IDENTIFIERS = {
    "app",
    "users",
    "refresh_tokens",
    "ai_sessions",
    "ai_messages",
    "ai_audit_logs",
    "pg_catalog",
    "pg_roles",
    "pg_shadow",
    "pg_authid",
    "pg_user",
    "pg_settings",
    "pg_stat_activity",
    "pg_stat_replication",
    "information_schema",
}
FORBIDDEN_FUNCTIONS = {
    "pg_read_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "pg_stat_file",
    "pg_sleep",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "pg_reload_conf",
    "current_setting",
    "set_config",
    "txid_current",
    "dblink",
    "dblink_exec",
    "lo_import",
    "lo_export",
    "lo_get",
    "lo_put",
    "copy",
}

ANALYST_FORBIDDEN_TABLES = {
    "operating_costs",
}
ANALYST_FORBIDDEN_COLUMNS = {
    "revenue_inr",
    "direct_cost_inr",
    "penalty_cost_inr",
    "total_cost_inr",
    "gross_margin_inr",
    "monthly_salary_inr",
    "purchase_cost_inr",
    "total_revenue_inr",
    "total_direct_cost_inr",
    "total_penalty_inr",
    "amount_inr",
}
ANALYST_FORBIDDEN_FUNCTIONS = {
    "row_to_json",
    "to_json",
    "to_jsonb",
    "hstore",
}
# Tables verified to contain zero restricted financial/salary/purchase-cost columns.
# Any wildcard expansion (`SELECT *` / `SELECT alias.*`) on a table outside this allowlist fails closed.
ANALYST_SAFE_STAR_TABLES = {
    "zones",
    "locations",
    "routes",
    "route_stops",
    "customers",
    "delivery_events",
    "maintenance_records",
    "dim_date",
    "dim_zone",
    "dim_vehicle",
    "dim_driver",
    "dim_route",
    "dim_customer",
    "fact_maintenance",
    "model_runs",
    "fuel_anomalies",
    "maintenance_risk",
}

FORBIDDEN_AST_TYPES = tuple(
    t
    for t in (
        getattr(exp, "Insert", None),
        getattr(exp, "Update", None),
        getattr(exp, "Delete", None),
        getattr(exp, "Drop", None),
        getattr(exp, "Alter", None),
        getattr(exp, "Create", None),
        getattr(exp, "Command", None),
        getattr(exp, "Transaction", None),
        getattr(exp, "Commit", None),
        getattr(exp, "Rollback", None),
        getattr(exp, "Set", None),
        getattr(exp, "Copy", None),
        getattr(exp, "Into", None),
    )
    if t is not None
)
MAX_ROWS = 100


class SQLGuardrailError(ValueError):
    """Raised whenever an AI-generated or ad-hoc SQL query violates safety or RBAC rules."""


def _strip_sql_literals_and_comments(sql: str) -> str:
    """Strip SQL comments and single-quoted string literals for safer keyword pre-checks."""
    no_block_comments = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    no_line_comments = re.sub(r"--[^\n]*", " ", no_block_comments)
    return re.sub(r"'(?:''|[^'])*'", "''", no_line_comments)


def _enclosing_select(node: exp.Expression) -> exp.Select | None:
    cur = node.parent
    while cur is not None:
        if isinstance(cur, exp.Select):
            return cur
        cur = cur.parent
    return None


def _select_direct_table_aliases(select_node: exp.Select, cte_names: set[str]) -> tuple[dict[str, str], bool]:
    """Map aliases directly in a Select's FROM/JOIN clauses to base table names.

    Returns `(alias_to_table, has_unresolvable_source)` where `has_unresolvable_source` is True
    if any source in this SELECT is a CTE, subquery, or table function (requiring fail-closed
    handling for wildcard expansions).
    """
    alias_map: dict[str, str] = {}
    has_unresolvable = False

    sources: list[exp.Expression] = []
    from_clause = select_node.args.get("from_") or select_node.args.get("from")
    if from_clause is not None and from_clause.this is not None:
        sources.append(from_clause.this)
    for join in select_node.args.get("joins") or []:
        if join.this is not None:
            sources.append(join.this)

    if not sources:
        return alias_map, True

    for src in sources:
        if isinstance(src, exp.Table):
            tname = (src.name or "").lower()
            schema = (src.db or "").lower()
            if not tname or (not schema and tname in cte_names):
                has_unresolvable = True
                continue
            alias = (src.alias or tname).lower()
            alias_map[alias] = tname
            alias_map[tname] = tname
        else:
            has_unresolvable = True

    return alias_map, has_unresolvable


def _enforce_analyst_financial_isolation(ast: exp.Expression) -> None:
    """Block analyst access to confidential financial tables/columns across the full AST.

    Fails closed if any table, column, composite field access, row-to-JSON helper, or
    wildcard (`SELECT *` / `SELECT alias.*`) could expose restricted financial data.
    """
    try:
        cte_names = {
            (cte.alias_or_name or "").lower()
            for cte in ast.find_all(exp.CTE)
            if cte.alias_or_name
        }

        # 1. Block restricted financial tables everywhere (FROM, JOIN, CTE, subquery, UNION)
        for table in ast.find_all(exp.Table):
            tname = (table.name or "").lower()
            if tname in ANALYST_FORBIDDEN_TABLES:
                raise SQLGuardrailError(
                    f"Access to restricted financial table '{table.sql(dialect='postgres')}' is blocked for analyst role."
                )

        # 2. Block restricted financial columns anywhere in the AST (SELECT, WHERE, GROUP BY,
        #    HAVING, ORDER BY, JOIN ON, CTEs, subqueries, CASE, aggregates, aliased projections)
        for col in ast.find_all(exp.Column):
            cname = (col.name or "").lower()
            if cname in ANALYST_FORBIDDEN_COLUMNS:
                raise SQLGuardrailError(
                    f"Access to restricted financial column '{cname}' is blocked for analyst role."
                )

        # 3. Block composite record field access like `(d).revenue_inr`
        for dot in ast.find_all(exp.Dot):
            rhs = dot.expression
            rhs_name = (getattr(rhs, "name", "") or "").lower()
            if rhs_name in ANALYST_FORBIDDEN_COLUMNS:
                raise SQLGuardrailError(
                    f"Access to restricted financial field '{rhs_name}' is blocked for analyst role."
                )

        # 4. Block row-serialization functions that bypass column projection checks
        for fn in ast.find_all(exp.Anonymous):
            if (fn.name or "").lower() in ANALYST_FORBIDDEN_FUNCTIONS:
                raise SQLGuardrailError(
                    f"Function '{fn.name}' is blocked for analyst role to protect restricted columns."
                )
        for fn in ast.find_all(exp.Func):
            fname = (fn.sql_name() or "").lower()
            if fname in ANALYST_FORBIDDEN_FUNCTIONS:
                raise SQLGuardrailError(
                    f"Function '{fname}' is blocked for analyst role to protect restricted columns."
                )

        # 5. Wildcard (`*` and `alias.*`) fail-closed protection
        for star in ast.find_all(exp.Star):
            # COUNT(*) only counts rows and does not project restricted columns
            if isinstance(star.parent, exp.Count):
                continue

            select_node = _enclosing_select(star)
            if select_node is None:
                raise SQLGuardrailError(
                    "Wildcard '*' selection cannot be safely verified for analyst role; specify explicit non-financial columns."
                )

            alias_map, has_unresolvable = _select_direct_table_aliases(select_node, cte_names)

            # Qualified wildcard: e.g. `SELECT d.* FROM ops.deliveries d`
            if isinstance(star.parent, exp.Column) and star.parent.table:
                qualifier = star.parent.table.lower()
                resolved_table = alias_map.get(qualifier)
                if resolved_table is None or resolved_table not in ANALYST_SAFE_STAR_TABLES:
                    raise SQLGuardrailError(
                        f"Wildcard selection '{qualifier}.*' is blocked for analyst role because it may expose restricted financial columns. "
                        "Select explicit non-financial columns instead."
                    )
                continue

            # Unqualified wildcard: `SELECT *`
            if has_unresolvable or not alias_map:
                raise SQLGuardrailError(
                    "Wildcard 'SELECT *' over subqueries or CTEs is blocked for analyst role; select explicit non-financial columns."
                )
            for resolved_table in set(alias_map.values()):
                if resolved_table not in ANALYST_SAFE_STAR_TABLES:
                    raise SQLGuardrailError(
                        f"Wildcard 'SELECT *' on table '{resolved_table}' is blocked for analyst role because it contains restricted financial columns. "
                        "Select explicit non-financial columns instead."
                    )
    except SQLGuardrailError:
        raise
    except Exception as exc:
        raise SQLGuardrailError(
            f"Query could not be safely validated for analyst financial isolation: {exc}"
        ) from exc


def validate_and_rewrite_sql(
    raw_sql: str,
    max_rows: int = MAX_ROWS,
    user_role: str = "admin",
) -> str:
    if not raw_sql or not raw_sql.strip():
        raise SQLGuardrailError("Empty SQL query.")

    cleaned = raw_sql.strip().rstrip(";").strip()
    unquoted = _strip_sql_literals_and_comments(cleaned)
    if ";" in unquoted:
        raise SQLGuardrailError("Multiple SQL statements are prohibited.")

    # Quick regex pre-check on unquoted SQL (avoids false positives inside string literals)
    if re.search(
        r"\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|execute|call|do|vacuum|set|merge)\b",
        unquoted.lower(),
    ):
        raise SQLGuardrailError("Only read-only SELECT queries are permitted.")

    try:
        parsed_list = sqlglot.parse(cleaned, read="postgres")
    except Exception as exc:
        raise SQLGuardrailError(f"Invalid PostgreSQL syntax: {exc}") from exc

    if len(parsed_list) != 1 or parsed_list[0] is None:
        raise SQLGuardrailError("Exactly one SELECT statement is required.")

    ast = parsed_list[0]
    if not isinstance(ast, (exp.Select, exp.Union)):
        raise SQLGuardrailError(f"Disallowed statement type: {type(ast).__name__}. Only SELECT is allowed.")

    # Walk AST to block nested mutating/DDL/INTO nodes, forbidden tables, and unsafe functions
    for node in ast.walk():
        if isinstance(node, FORBIDDEN_AST_TYPES):
            raise SQLGuardrailError(f"Disallowed SQL clause or operation: {type(node).__name__}.")

    for table in ast.find_all(exp.Table):
        schema = (table.db or "").lower()
        tname = (table.name or "").lower()
        if schema in FORBIDDEN_IDENTIFIERS or tname in FORBIDDEN_IDENTIFIERS:
            raise SQLGuardrailError(f"Access to restricted schema/table '{schema}.{tname}' is blocked.")
        if schema and schema not in ALLOWED_SCHEMAS:
            raise SQLGuardrailError(f"Schema '{schema}' is not in allowlist ({', '.join(sorted(ALLOWED_SCHEMAS))}).")

    for fn in ast.find_all(exp.Anonymous):
        if (fn.name or "").lower() in FORBIDDEN_FUNCTIONS:
            raise SQLGuardrailError(f"Function '{fn.name}' is blocked for security.")

    for fn in ast.find_all(exp.Func):
        fname = (fn.sql_name() or "").lower()
        if fname in FORBIDDEN_FUNCTIONS:
            raise SQLGuardrailError(f"Function '{fname}' is blocked for security.")

    # Enforce role-aware financial isolation (fail closed for any non-privileged role)
    normalized_role = (user_role or "").strip().lower()
    if normalized_role not in PRIVILEGED_FINANCIAL_ROLES:
        _enforce_analyst_financial_isolation(ast)

    # Enforce LIMIT <= max_rows
    existing_limit = ast.args.get("limit")
    if existing_limit is None:
        ast = ast.limit(max_rows)
    else:
        try:
            lim_val = int(existing_limit.expression.name)
            if lim_val > max_rows:
                ast = ast.limit(max_rows)
        except Exception:
            ast = ast.limit(max_rows)

    return ast.sql(dialect="postgres")


def execute_safe_readonly_sql(
    raw_sql: str,
    max_rows: int = MAX_ROWS,
    user_role: str = "admin",
) -> dict[str, Any]:
    safe_sql = validate_and_rewrite_sql(raw_sql, max_rows=max_rows, user_role=user_role)
    with get_readonly_db() as conn, conn.cursor() as cur:
        cur.execute(safe_sql)
        rows = list(cur.fetchmany(max_rows))
        columns = [d.name for d in cur.description] if cur.description else []
    # Convert Decimal/date/UUID objects to JSON-safe values
    serializable_rows = [
        {k: (float(v) if hasattr(v, "as_tuple") else (v.isoformat() if hasattr(v, "isoformat") else v)) for k, v in r.items()}
        for r in rows
    ]
    return {
        "sql": safe_sql,
        "columns": columns,
        "row_count": len(serializable_rows),
        "rows": serializable_rows,
    }

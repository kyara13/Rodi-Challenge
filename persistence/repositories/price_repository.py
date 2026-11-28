from persistence.database import get_conn


def get_prices(codes: list[str]) -> dict[str, float]:
    if not codes:
        return {}
    with get_conn() as conn:
        rows = conn.execute("SELECT code, price_eur FROM price_catalog WHERE code = ANY(%s)", (codes,)).fetchall()
    return {r["code"]: float(r["price_eur"]) for r in rows}

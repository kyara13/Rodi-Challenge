from persistence.database import get_conn

LANG_COLUMNS = {"es": "label_es", "ca": "label_ca", "pt": "label_pt", "en": "label_en", "fr": "label_fr"}


def get_prices(codes: list[str], language: str = "es") -> dict[str, dict]:
    """{code: {"price": 95.0, "label": "Neumático 16\\""}} con la etiqueta en el idioma del cliente."""
    if not codes:
        return {}
    col = LANG_COLUMNS.get(language, "label_es")
    with get_conn() as conn:
        rows = conn.execute(
            f"SELECT code, price_eur, COALESCE({col}, label_es) AS label FROM price_catalog WHERE code = ANY(%s)",
            (codes,),
        ).fetchall()
    return {r["code"]: {"price": float(r["price_eur"]), "label": r["label"]} for r in rows}

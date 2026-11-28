from rodi.message import customer_message, whatsapp_link
from rodi.schemas import Damage, TreadDepth, TyreReport, TyreResult, VehicleCheckin


def _report(*tyres):
    return TyreReport(tyres=list(tyres), recommendations=[], summary="")


def _tread(depth):
    return TreadDepth(inner_mm=depth, center_mm=depth, outer_mm=depth)


def test_all_ok_message_is_reassuring_and_includes_estimate():
    report = _report(
        TyreResult(position="DI", tread=_tread(6.0), status="correcto", remaining_km_estimate=24000),
        TyreResult(position="DD", tread=_tread(5.5), status="correcto", remaining_km_estimate=21000),
    )

    message = customer_message(report, "1234 ABC")

    assert "¡Hola!" in message and "*1234 ABC*" in message
    assert "Los neumáticos están en buen estado" in message
    assert "unos 21.000 km" in message
    assert "Delantero izquierdo" not in message
    assert len(message.splitlines()) <= 12


def test_one_illegal_tyre_has_depth_and_action():
    report = _report(
        TyreResult(position="DI", tread=_tread(1.2), status="ilegal"),
        TyreResult(position="DD", tread=_tread(6.0), status="correcto"),
    )

    message = customer_message(report, "B 1234 CD")

    assert "*Delantero izquierdo*: 1,2 mm" in message
    assert "ilegal" in message and "cambiar cuanto antes" in message
    assert "Delantero derecho" not in message


def test_missing_tread_data_never_prints_none():
    message = customer_message(_report(TyreResult(position="TI")), "")

    assert "Trasero izquierdo" in message
    assert "dibujo pendiente de medir" in message
    assert "None" not in message
    assert "tu vehículo" in message


def test_checkin_adds_count_without_damage_details():
    checkin = VehicleCheckin(damages=[
        Damage(id=1, zone="Capó", description="Abolladura", severity="media",
               t_start=1, t_end=2),
        Damage(id=2, zone="Puerta", description="Rayada", severity="baja",
               t_start=3, t_end=4),
    ])

    message = customer_message(_report(TyreResult(position="DI", status="correcto")), "1234 ABC", checkin)

    assert "Hemos registrado 2 puntos en la carrocería a la entrada" in message
    assert "Abolladura" not in message and "Capó" not in message
    assert "respóndenos" in message.lower() and "Rodi Motor Services" in message


def test_whatsapp_link_encodes_text_and_cleans_phone():
    text = "Hola José\n¿Qué tal?"

    link = whatsapp_link(text, "+34 600-123-456")

    assert link == "https://wa.me/34600123456?text=Hola%20Jos%C3%A9%0A%C2%BFQu%C3%A9%20tal%3F"
    assert whatsapp_link(text).startswith("https://wa.me/?text=")

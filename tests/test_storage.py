from rodi import checkout, storage
from rodi.schemas import Damage, TyreReport, VehicleCheckin


def _damage(i, zone):
    return Damage(id=i, zone=zone, description="Rayada", severity="media", t_start=1, t_end=2)


def test_plate_normalization():
    assert storage.normalize_plate(" 1234-abc ") == "1234ABC"
    assert storage.is_valid_plate("1234 ABC")
    assert not storage.is_valid_plate("AB")


def test_save_and_compare_entry_exit(tmp_path):
    url = f"sqlite:///{tmp_path / 'rodi.db'}"
    entry = VehicleCheckin(damages=[_damage(1, "Paragolpes delantero, esquina izquierda")])
    report = TyreReport(tyres=[], recommendations=[], summary="ok")
    storage.save_inspection("1234 ABC", "entrada", report, entry, {"cliente": "Ana"}, url=url)
    saved = storage.latest_inspection("1234abc", "entrada", url=url)
    assert saved is not None and saved.reception == {"cliente": "Ana"}
    assert saved.vehicle_checkin.damages[0].zone.startswith("Paragolpes")
    assert storage.latest_inspection("1234ABC", "salida", url=url) is None

    exit_ = VehicleCheckin(damages=[_damage(1, "Paragolpes delantero izquierdo"), _damage(2, "Puerta trasera derecha")])
    new = checkout.new_damages(saved.vehicle_checkin, exit_)
    assert [d.zone for d in new] == ["Puerta trasera derecha"]


def test_latest_returns_most_recent(tmp_path):
    url = f"sqlite:///{tmp_path / 'rodi.db'}"
    storage.save_inspection("1234ABC", "entrada", checkin=VehicleCheckin(plate="first"), url=url)
    storage.save_inspection("1234ABC", "entrada", checkin=VehicleCheckin(plate="second"), url=url)
    assert storage.latest_inspection("1234ABC", "entrada", url=url).vehicle_checkin.plate == "second"

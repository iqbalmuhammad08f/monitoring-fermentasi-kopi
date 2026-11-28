#!/usr/bin/env python3
"""Selaraskan `devices.config` di database dengan config AKTIF di alat.

Sumber kebenaran adalah alat: config yang benar-benar dipakai firmware ada di
NVS dan bisa dicetak dengan perintah serial `CFG` (JSON). Tool ini membacanya
lewat serial TANPA mereset board — reset akan menghapus ring buffer 360 record.

Alasan tool ini ada:
  DB dan alat bisa berbeda bila config pernah diubah lewat MQTT langsung
  (mis. saat uji M1) tanpa melewati backend. Setelah M3.2 semua perubahan
  lewat PUT /api/config, tetapi data lama tetap perlu diselaraskan sekali.

Pemakaian (dari root repo):
    python3 tools/sync-device-config.py            # hanya tampilkan selisih
    python3 tools/sync-device-config.py --apply    # tulis ke database

Prasyarat: /dev/ttyUSB0 tidak dipakai proses lain (serial monitor/upload),
alat menyala, dan container kopi-postgres hidup.
"""
from __future__ import annotations

import json
import os
import select
import subprocess
import sys
import termios
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = os.environ.get("SERIAL_PORT", "/dev/ttyUSB0")
BAUD = termios.B115200


def env() -> dict[str, str]:
    values: dict[str, str] = {}
    with open(os.path.join(ROOT, ".env"), encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"')
    return values


ENV = env()


def read_device_config(timeout: float = 10.0) -> dict:
    """Kirim `CFG` lalu tangkap satu baris JSON. Tidak melakukan reset."""
    fd = os.open(PORT, os.O_RDWR | os.O_NOCTTY)
    attrs = termios.tcgetattr(fd)
    attrs[0] = 0
    attrs[1] = 0
    attrs[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
    attrs[3] = 0
    attrs[4] = BAUD
    attrs[5] = BAUD
    termios.tcsetattr(fd, termios.TCSANOW, attrs)

    # Buang data basi di buffer driver.
    while select.select([fd], [], [], 0.1)[0]:
        os.read(fd, 4096)

    buf = b""
    start = time.time()
    sent_at: float | None = None

    while time.time() - start < timeout:
        now = time.time() - start
        if sent_at is None and now >= 1.0:
            os.write(fd, b"CFG\n")
            sent_at = now
        ready, _, _ = select.select([fd], [], [], 0.2)
        if not ready:
            continue
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        buf += chunk

        # Hanya proses baris yang SUDAH diakhiri newline. Chunk read bisa
        # memotong JSON di tengah, dan splitlines() akan menganggap potongan
        # itu sebagai baris utuh (JSONDecodeError: Unterminated string).
        while b"\n" in buf:
            raw, buf = buf.split(b"\n", 1)
            line = raw.decode("utf-8", "replace").strip()
            if line.startswith("{") and '"schema"' in line:
                os.close(fd)
                return json.loads(line)

    os.close(fd)
    raise RuntimeError(
        f"Tidak menerima JSON config dari {PORT} dalam {timeout:.0f} s. "
        "Pastikan alat menyala dan port tidak dipakai proses lain."
    )


def psql_json(sql: str) -> str:
    result = subprocess.run(
        [
            "podman",
            "exec",
            "-e",
            f"PGPASSWORD={ENV['POSTGRES_PASSWORD']}",
            "kopi-postgres",
            "psql",
            "-U",
            ENV.get("POSTGRES_USER", "kopi"),
            "-d",
            ENV.get("POSTGRES_DB", "kopi"),
            "-tA",
            "-c",
            sql,
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"psql gagal: {result.stderr.strip()}")
    return result.stdout.strip()


# Field yang ADA di PRD §12.4 tetapi tidak di-round-trip oleh firmware v1.1
# (`configToJson` hanya menulis field yang dipakai alat). Nilainya dipertahankan
# dari DB, tidak dihapus, supaya kontrak PRD tetap utuh.
DB_ONLY_KEEP = {"calibration.mq3.status"}


def flatten(obj: dict, prefix: str = "") -> dict[str, object]:
    flat: dict[str, object] = {}
    for key, value in obj.items():
        path = f"{prefix}.{key}" if prefix else key
        if isinstance(value, dict):
            flat.update(flatten(value, path))
        else:
            flat[path] = value
    return flat


def main() -> int:
    apply = "--apply" in sys.argv
    device_id = ENV.get("DEVICE_ID", "fermenter-01")

    device_config = read_device_config()
    device_version = int(device_config.get("version", 0))
    print(f"Config alat: version={device_version}, {len(flatten(device_config))} field")

    row = psql_json(f"select config::text from devices where device_id = '{device_id}';")
    if not row:
        print(f"Device '{device_id}' tidak ada di database. Jalankan `npm run seed:demo` dulu.")
        return 1
    db_config = json.loads(row)
    db_version = int(psql_json(f"select config_version from devices where device_id = '{device_id}';"))

    print(f"Config DB  : version={db_version}")

    dev_flat = flatten(device_config)
    db_flat = flatten(db_config)
    diffs = [
        (key, db_flat.get(key, "<tidak ada>"), dev_flat[key])
        for key in sorted(dev_flat)
        if db_flat.get(key, "<tidak ada>") != dev_flat[key]
    ]
    only_db = sorted(set(db_flat) - set(dev_flat) - DB_ONLY_KEEP)
    kept_db_only = sorted(set(db_flat) - set(dev_flat) & DB_ONLY_KEEP)

    if diffs:
        print(f"\n{len(diffs)} field berbeda (DB -> alat):")
        for key, old, new in diffs:
            print(f"  {key}: {old!r} -> {new!r}")
    if kept_db_only:
        print(f"\n{len(kept_db_only)} field hanya ada di DB dan dipertahankan: {', '.join(kept_db_only)}")
    if only_db:
        print(f"\n{len(only_db)} field hanya ada di DB (akan dihapus): {', '.join(only_db)}")

    if not diffs and not only_db and db_version == device_version:
        print("\nDatabase sudah selaras dengan alat.")
        return 0

    if not apply:
        print("\nBelum ada yang ditulis. Jalankan dengan --apply untuk menyelaraskan.")
        return 0

    # Tulis config alat apa adanya (termasuk `version`) supaya DB == alat.
    merged = json.loads(json.dumps(device_config))
    for path in kept_db_only:
        *parents, leaf = path.split(".")
        target = merged
        for part in parents:
            target = target.setdefault(part, {})
        target[leaf] = db_flat[path]

    # `status` MQ-3 adalah metadata turunan: `pending_burn_in` hanya benar bila
    # r0_kohm kosong. Firmware tidak mengelolanya, jadi backend yang menjaga.
    mq3 = merged.get("calibration", {}).get("mq3", {})
    if "status" in mq3 and (mq3.get("r0_kohm") or 0) > 0:
        mq3["status"] = "estimated_air_clean"

    payload = json.dumps(merged)
    psql_json(
        "update devices set "
        f"config = $json${payload}$json$::jsonb, "
        f"config_version = {device_version}, "
        "config_status = 'applied', "
        "config_updated_at = now() "
        f"where device_id = '{device_id}' returning device_id;"
    )

    verify = json.loads(psql_json(f"select config::text from devices where device_id = '{device_id}';"))
    kept = flatten(verify)
    expected = flatten(merged)
    remaining = [key for key in set(expected) | set(kept) if kept.get(key) != expected.get(key)]
    if remaining:
        print(f"GAGAL: setelah update masih ada {len(remaining)} field berbeda: {remaining}")
        return 1

    print(f"\nDatabase diselaraskan: version={device_version}, config_status='applied', {len(kept)} field cocok.")
    if kept_db_only:
        print(f"Field PRD yang dipertahankan (tidak dikirim firmware): {', '.join(kept_db_only)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Verifikasi keamanan broker M2.5.

Prasyarat: mosquitto berjalan dengan allow_anonymous false + ACL, backend
hidup (tidak wajib), dan kredensial ada di .env.

Yang diuji:
  1. anonymous ditolak
  2. user/sandi salah ditolak
  3. device boleh subscribe + publish topik miliknya
  4. device TIDAK boleh subscribe topik device lain (AC terpenting)
  5. device dengan wildcard `kopi/v1/#` tidak menerima pesan device lain
  6. device tidak boleh publish ke `config` miliknya (memalsukan config)
  7. backend tidak boleh publish telemetry (memalsukan data)
  8. backend boleh menulis config dan device menerimanya
  9. backend boleh membaca telemetry

Catatan: `mosquitto_pub` QoS 0 tetap keluar kode 0 walau ACL menolak, jadi
setiap uji penolakan diverifikasi lewat subscriber, bukan exit code.

Pemakaian (dari root repo):
    python3 tools/verify-m2-broker.py
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTAINER = "kopi-mosquitto"
PROBE_DEVICE = "verify-probe-01"
PROBE_PASSWORD = "verify-probe-pass"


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
API_USER = ENV.get("MQTT_USERNAME", "kopi-api")
API_PASS = ENV["MQTT_PASSWORD"]
DEVICE_ID = ENV.get("DEVICE_ID", "fermenter-01")
DEVICE_PASS = ENV["MQTT_DEVICE_PASSWORD"]


def exec_in(args: list[str], stdin: str | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["podman", "exec", "-i", CONTAINER, *args],
        input=stdin,
        capture_output=True,
        text=True,
    )


def publish(topic: str, message: str, *, user: str | None = None, password: str | None = None, qos: int = 1) -> None:
    args = ["mosquitto_pub", "-h", "127.0.0.1", "-p", "1883", "-t", topic, "-m", message, "-q", str(qos)]
    if user:
        args += ["-u", user, "-P", password or ""]
    exec_in(args)


def run_capture(topic: str, *, user: str | None, password: str | None, action, seconds: float = 4) -> str:
    with tempfile.NamedTemporaryFile("r", suffix=".txt", delete=False) as handle:
        path = handle.name
    args = ["timeout", str(int(seconds) + 2), "mosquitto_sub", "-h", "127.0.0.1", "-p", "1883", "-t", topic, "-v"]
    if user:
        args += ["-u", user, "-P", password or ""]
    out = open(path, "w")
    proc = subprocess.Popen(["podman", "exec", CONTAINER, *args], stdout=out, stderr=subprocess.STDOUT)
    try:
        time.sleep(1.5)
        action()
        time.sleep(seconds)
    finally:
        proc.wait(timeout=15)
        out.close()
    with open(path, encoding="utf-8") as handle:
        text = handle.read()
    os.unlink(path)
    return text.strip()


def main() -> int:
    failures: list[str] = []

    def check(name: str, condition: bool, detail: str) -> None:
        print(f"[{'OK ' if condition else 'GAGAL'}] {name}: {detail}")
        if not condition:
            failures.append(name)

    # Device pembanding supaya isolasi antar-device bisa dibuktikan.
    exec_in(["mosquitto_passwd", "-b", "/mosquitto/config/passwd", PROBE_DEVICE, PROBE_PASSWORD])

    try:
        anonymous = exec_in(["mosquitto_pub", "-h", "127.0.0.1", "-p", "1883", "-t", "kopi/v1/x/telemetry", "-m", "x"])
        check(
            "anonymous ditolak",
            "not authorised" in (anonymous.stdout + anonymous.stderr).lower(),
            (anonymous.stdout + anonymous.stderr).strip().splitlines()[0] if (anonymous.stdout + anonymous.stderr).strip() else "tanpa pesan",
        )

        wrong = exec_in(
            ["mosquitto_pub", "-h", "127.0.0.1", "-p", "1883", "-u", DEVICE_ID, "-P", "salah", "-t", f"kopi/v1/{DEVICE_ID}/telemetry", "-m", "x"]
        )
        check(
            "password salah ditolak",
            "not authorised" in (wrong.stdout + wrong.stderr).lower(),
            "Connection Refused: not authorised",
        )

        own = run_capture(
            f"kopi/v1/{DEVICE_ID}/config",
            user=DEVICE_ID,
            password=DEVICE_PASS,
            action=lambda: publish(f"kopi/v1/{DEVICE_ID}/config", '{"version":900,"probe":"own"}', user=API_USER, password=API_PASS),
        )
        check("device menerima config sendiri", "probe" in own, own or "<kosong>")

        other = run_capture(
            f"kopi/v1/{PROBE_DEVICE}/config",
            user=DEVICE_ID,
            password=DEVICE_PASS,
            action=lambda: publish(f"kopi/v1/{PROBE_DEVICE}/config", '{"probe":"other"}', user=API_USER, password=API_PASS),
        )
        check("device TIDAK menerima config device lain", other == "", other or "<kosong>")

        wildcard = run_capture(
            "kopi/v1/#",
            user=DEVICE_ID,
            password=DEVICE_PASS,
            action=lambda: (
                publish(f"kopi/v1/{DEVICE_ID}/config", '{"probe":"wild-own"}', user=API_USER, password=API_PASS),
                publish(f"kopi/v1/{PROBE_DEVICE}/config", '{"probe":"RAHASIA-LAIN"}', user=API_USER, password=API_PASS),
            ),
        )
        check(
            "wildcard hanya topik sendiri",
            "wild-own" in wildcard and "RAHASIA-LAIN" not in wildcard,
            wildcard.replace("\n", " | ") or "<kosong>",
        )

        fake_config = run_capture(
            f"kopi/v1/{DEVICE_ID}/config",
            user=API_USER,
            password=API_PASS,
            action=lambda: publish(
                f"kopi/v1/{DEVICE_ID}/config", '{"probe":"DEVICE-PALSU"}', user=DEVICE_ID, password=DEVICE_PASS
            ),
        )
        check("device tidak bisa memalsukan config", fake_config == "", fake_config or "<kosong>")

        fake_telemetry = run_capture(
            f"kopi/v1/{DEVICE_ID}/telemetry",
            user=API_USER,
            password=API_PASS,
            action=lambda: publish(
                f"kopi/v1/{DEVICE_ID}/telemetry", '{"probe":"API-PALSU"}', user=API_USER, password=API_PASS
            ),
        )
        check("backend tidak bisa memalsukan telemetry", fake_telemetry == "", fake_telemetry or "<kosong>")

        delivered = run_capture(
            f"kopi/v1/{DEVICE_ID}/command",
            user=DEVICE_ID,
            password=DEVICE_PASS,
            action=lambda: publish(
                f"kopi/v1/{DEVICE_ID}/command", '{"probe":"command-ok"}', user=API_USER, password=API_PASS
            ),
        )
        check("backend bisa menulis command", "command-ok" in delivered, delivered or "<kosong>")

        telemetry = run_capture(
            f"kopi/v1/{DEVICE_ID}/telemetry",
            user=API_USER,
            password=API_PASS,
            action=lambda: publish(
                f"kopi/v1/{DEVICE_ID}/telemetry",
                json.dumps({"probe": "telemetry-ok", "msg_id": f"{DEVICE_ID}:probe:{int(time.time())}"}),
                user=DEVICE_ID,
                password=DEVICE_PASS,
            ),
        )
        check("backend bisa membaca telemetry", "telemetry-ok" in telemetry, telemetry or "<kosong>")

        # Bersihkan retained pesan uji supaya alat tidak menerima config palsu.
        publish(f"kopi/v1/{DEVICE_ID}/config", "", user=API_USER, password=API_PASS, qos=1)
        publish(f"kopi/v1/{PROBE_DEVICE}/config", "", user=API_USER, password=API_PASS, qos=1)
        exec_in(["mosquitto_pub", "-h", "127.0.0.1", "-p", "1883", "-u", API_USER, "-P", API_PASS, "-t", f"kopi/v1/{DEVICE_ID}/config", "-r", "-n"])
    finally:
        exec_in(["mosquitto_passwd", "-D", "/mosquitto/config/passwd", PROBE_DEVICE])

    if failures:
        print(f"\n{len(failures)} pemeriksaan GAGAL: {', '.join(failures)}")
        return 1

    print("\nSemua pemeriksaan keamanan broker lulus.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

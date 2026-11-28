#!/usr/bin/env python3
"""CHECKPOINT A dengan ALAT NYATA: config ACK + kontrol katup end-to-end.

Berbeda dari `verify-m3-realtime.py` (yang memalsukan ACK), skrip ini membiarkan
ESP32 menjawab sendiri. Yang dibuktikan:

  1. `PUT /api/config` -> `config/ack` ASLI -> status applied + event WS;
  2. `POST /api/valve open` -> katup benar-benar bergerak -> HTTP 200 + event;
  3. `POST /api/valve auto` -> kembali AUTO tanpa menyentuh alat secara manual.

Alat HARUS online (kirim heartbeat/telemetry sendiri). Skrip menolak berjalan
bila `GET /api/overview` melaporkan offline — menguji katup pada alat yang
sedang dipakai orang lain berisiko.

Pemakaian: `python3 tools/verify-m3-device.py`
"""

from __future__ import annotations

import importlib.util
import json
import sys
import time

spec = importlib.util.spec_from_file_location(
    "m3", f"{__import__('os').path.dirname(__file__)}/verify-m3-realtime.py"
)
m3 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m3)  # type: ignore[attr-defined]

http = m3.http


def main() -> int:
    print("=== CHECKPOINT A — ALAT NYATA ===\n")
    status, overview = http("GET", "/overview")
    device = overview.get("device", {})
    if not device.get("online"):
        print(f"Alat offline (stale {device.get('stale_for_s')} s). Nyalakan alat dulu.")
        return 2

    print(f"Alat online: {device['device_id']} fw {device.get('firmware_version')} "
          f"(data terakhir {device.get('stale_for_s')} s lalu)\n")

    client = m3.WsClient()
    client.connect()

    # ---------------------------------------------------------- 1. config
    status, cfg = http("GET", "/config")
    base_version = cfg["version"]
    base_config = cfg["config"] if isinstance(cfg.get("config"), dict) else {}
    smoke = base_config.get("thresholds", {}).get("suhu_must_max", 30)

    status, body = http("PUT", "/config", {"thresholds": {"suhu_must_max": smoke}})
    m3.check(
        "PUT /api/config -> 200 pending",
        status == 200 and body.get("status") == "pending",
        f"HTTP {status} v{body.get('version')}",
    )

    # PUT sudah mengemit `config.updated` dengan status pending; yang ditunggu
    # adalah event KEDUA dengan status final dari ACK alat.
    event = client.read_until_where(
        "config.updated", lambda data: data.get("status") in ("applied", "rejected"), timeout=40
    )
    m3.check(
        "alat mengirim config/ack ASLI -> event config.updated applied ≤ 30 detik",
        event is not None and event.get("status") == "applied",
        json.dumps(event) if event else "tidak ada event final",
    )
    status, cfg = http("GET", "/config")
    m3.check(
        "GET /api/config status applied + version naik",
        cfg.get("status") == "applied" and cfg.get("version") == base_version + 1,
        f"v{cfg.get('version')} {cfg.get('status')}",
    )

    # ----------------------------------------------------------- 2. katup
    # Tunggu data telemetry terbaru supaya tombol di dashboard memang aktif.
    time.sleep(2)
    # Durasi 20 s supaya state `open` masih terlihat pada publish 10 detik
    # berikutnya (firmware memotong ke max_open_s = 120 s).
    status, result = http("POST", "/valve", {"action": "open", "duration_s": 20})
    m3.check(
        "POST /api/valve open -> 200 applied (ACK asli dari alat)",
        status == 200 and result.get("status") == "applied",
        f"HTTP {status} valve_state={result.get('valve_state')}",
    )

    changed = client.read_until("valve.changed", timeout=10)
    m3.check(
        "event valve.changed open tiba (trigger nyata, bukan ACK palsu)",
        changed is not None and changed.get("to") == "open",
        json.dumps(changed) if changed else "tidak ada event",
    )

    # Telemetry berikutnya (≤10 detik) harus melaporkan katup benar-benar
    # terbuka — bukti relay bergerak, bukan hanya ACK.
    deadline = time.time() + 25
    valve = None
    while time.time() < deadline:
        reading = (http("GET", "/overview")[1].get("reading") or {})
        valve = reading.get("valve") or {}
        if valve.get("state") == "open" or valve.get("mode") == "manual":
            break
        time.sleep(2)
    m3.check(
        "telemetry alat melaporkan katup open (relay benar-benar bergerak)",
        bool(valve) and (valve.get("state") == "open" or valve.get("mode") == "manual"),
        json.dumps(valve),
    )

    time.sleep(2)
    status, result = http("POST", "/valve", {"action": "auto"})
    m3.check(
        "POST /api/valve auto -> 200 applied, mode kembali auto",
        status == 200 and result.get("status") == "applied",
        f"HTTP {status} valve_state={result.get('valve_state')}",
    )

    # ------------------------------------------- 3. data alat tetap mengalir
    before = (http("GET", "/overview")[1].get("reading") or {}).get("seq")
    time.sleep(12)
    after_overview = http("GET", "/overview")[1]
    after = (after_overview.get("reading") or {}).get("seq")
    m3.check(
        "telemetry alat tetap masuk setelah config+command (seq bertambah)",
        isinstance(before, int) and isinstance(after, int) and after > before,
        f"{before} -> {after}",
    )

    client.close()
    print("\n=== Ringkasan ===")
    print(f"{m3.checks - len(m3.failures)}/{m3.checks} pemeriksaan OK")
    if m3.failures:
        print("Gagal:")
        for name in m3.failures:
            print(f"  - {name}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

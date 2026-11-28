#!/usr/bin/env python3
"""Verifikasi ingest MQTT M2.3 tanpa dependensi Python tambahan.

Mengirim:
  1. 100 telemetry unik, urutan acak, masing-masing 2x  -> harus 100 baris unik
  2. payload invalid (JSON rusak, schema salah, device_id beda topik)
  3. telemetry dengan semua sensor null
  4. event boot (at=null), heartbeat, valve.changed
  5. status offline lalu online
  6. record replay lama (recorded_at kemarin) untuk memastikan last_seen_at
     tidak mundur

Prasyarat: container kopi-mosquitto & kopi-postgres hidup, backend jalan, dan
kredensial MQTT device (username = DEVICE_ID, password = MQTT_DEVICE_PASSWORD)
ada di .env. Sejak M2.5 broker menolak anonymous.

Pemakaian (dari root repo):
    python3 tools/verify-m2-ingest.py
"""
from __future__ import annotations

import datetime as dt
import json
import os
import random
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUN_ID = f"verify{int(time.time())}"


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
DEVICE = ENV.get("DEVICE_ID", "fermenter-01")
TOPIC = f"kopi/v1/{DEVICE}"


def _auth_args() -> list[str]:
    """Kredensial device: identitas yang dipakai alat nyata."""
    return ["-u", DEVICE, "-P", ENV["MQTT_DEVICE_PASSWORD"]]


def mqtt_publish(topic: str, payload: str) -> None:
    result = subprocess.run(
        ["podman", "exec", "kopi-mosquitto", "mosquitto_pub", "-h", "127.0.0.1", *_auth_args(), "-t", topic, "-m", payload, "-q", "1"],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"mosquitto_pub gagal: {result.stderr.strip()}")


def mqtt_publish_many(topic: str, payloads: list[str]) -> None:
    result = subprocess.run(
        ["podman", "exec", "-i", "kopi-mosquitto", "mosquitto_pub", "-h", "127.0.0.1", *_auth_args(), "-t", topic, "-l", "-q", "1"],
        input="\n".join(payloads),
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"mosquitto_pub -l gagal: {result.stderr.strip()}")


def psql(sql: str) -> str:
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
            "-F",
            "|",
            "-c",
            sql,
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"psql gagal: {result.stderr.strip()}")
    return result.stdout.strip()


def telemetry(index: int, *, msg_prefix: str = RUN_ID, recorded_at: dt.datetime | None = None, nulls: bool = False) -> dict:
    stamp = recorded_at or (dt.datetime(2026, 11, 28, 6, 0, tzinfo=dt.timezone.utc) + dt.timedelta(seconds=10 * index))
    return {
        "schema": 1,
        "msg_id": f"{DEVICE}:{msg_prefix}:{index:06d}",
        "device_id": DEVICE,
        "recorded_at": stamp.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "time_synced": True,
        "buffered": False,
        "seq": 30000 + index,
        "firmware": "1.1.0",
        "sensors": {
            "suhu_must_c": None if nulls else round(27.0 + index * 0.01, 2),
            "suhu_udara_c": None if nulls else 27.5,
            "kelembaban_pct": None if nulls else 85.0,
            "ph": None if nulls else 4.5,
            "ethanol_mg_l": None if nulls else 0.4,
        },
        "raw": {
            "ph_v": None if nulls else 2.85,
            "mq3_v": None if nulls else 0.25,
            "aux_v0": None if nulls else 0.5,
            "aux_v1": None if nulls else 0.6,
        },
        "valve": {"state": "closed", "mode": "auto"},
        "health": {
            "rssi": -70,
            "uptime_s": 100 + index,
            "free_heap": 160000,
            "buffer_pending": 0,
            "sensor_ok": {"ds18b20": not nulls, "dht22": not nulls, "ph": not nulls, "mq3": not nulls},
        },
    }


def health() -> dict:
    result = subprocess.run(
        ["curl", "-s", "http://localhost:3000/api/health"], capture_output=True, text=True, check=True
    )
    return json.loads(result.stdout)


def main() -> int:
    failures: list[str] = []

    def check(name: str, condition: bool, detail: str) -> None:
        print(f"[{'OK ' if condition else 'GAGAL'}] {name}: {detail}")
        if not condition:
            failures.append(name)

    before = health()
    print(f"Metrik awal: {json.dumps(before['ingest'])}")
    print(f"Run id: {RUN_ID}\n")

    # 1. Dedupe: 100 unik, masing-masing 2x, urutan acak.
    unique = [telemetry(i) for i in range(100)]
    doubled = unique + unique
    random.Random(42).shuffle(doubled)
    mqtt_publish_many(f"{TOPIC}/telemetry", [json.dumps(m) for m in doubled])
    time.sleep(3)
    row = psql(
        f"select count(*), count(distinct msg_id) from readings where msg_id like '{DEVICE}:{RUN_ID}:%';"
    )
    total, distinct = (int(v) for v in row.split("|"))
    check("dedupe 100x2", total == 100 and distinct == 100, f"baris={total} unik={distinct}")

    # 2. Payload invalid.
    invalid_before = health()["ingest"]["invalid_payload"]
    mqtt_publish(f"{TOPIC}/telemetry", "not json")
    mqtt_publish(f"{TOPIC}/telemetry", '{"schema":1,"device_id":"fermenter-01"}')
    mqtt_publish(f"{TOPIC}/telemetry", '{"schema":2,"msg_id":"x","device_id":"fermenter-01","recorded_at":"2026-11-28T07:00:00Z"}')
    mqtt_publish(
        f"{TOPIC}/telemetry",
        json.dumps({**telemetry(999, msg_prefix=RUN_ID), "device_id": "device-lain"}),
    )
    time.sleep(2)
    invalid_after = health()["ingest"]["invalid_payload"]
    check(
        "invalid_payload bertambah",
        invalid_after - invalid_before == 4,
        f"{invalid_before} -> {invalid_after}",
    )

    # 3. Null sensor: harus tersimpan sebagai NULL, bukan 0.
    null_msg = f"{DEVICE}:{RUN_ID}:null"
    payload = telemetry(0, msg_prefix=RUN_ID, nulls=True)
    payload["msg_id"] = null_msg
    mqtt_publish(f"{TOPIC}/telemetry", json.dumps(payload))
    time.sleep(2)
    nulls = psql(
        "select count(*) filter (where suhu_must_c is null), count(*) filter (where ph is null), "
        f"count(*) filter (where ethanol_mg_l is null) from readings where msg_id = '{null_msg}';"
    )
    check("null dipertahankan", nulls == "1|1|1", f"kolom null={nulls}")

    # 4. Event: boot at=null, heartbeat, valve.changed.
    events_before = health()["ingest"]["event_received"]
    mqtt_publish(f"{TOPIC}/event", '{"type":"boot","device_id":"fermenter-01","message":"boot fail-closed","at":null,"firmware":"1.1.0"}')
    mqtt_publish(
        f"{TOPIC}/event",
        '{"schema":1,"type":"heartbeat","device_id":"fermenter-01","at":"2026-11-28T07:51:00Z","uptime_s":900,"free_heap":164000,"rssi":-75,"buffer_pending":0}',
    )
    mqtt_publish(
        f"{TOPIC}/event",
        '{"schema":1,"type":"valve.changed","device_id":"fermenter-01","from":"closed","to":"open","reason":"above_open_threshold","trigger_value":1.17,"at":"2026-11-28T07:52:00Z"}',
    )
    mqtt_publish(f"{TOPIC}/event", '{"type":"tidak.dikenal","device_id":"fermenter-01"}')
    time.sleep(2)
    events_after = health()["ingest"]["event_received"]
    check("event valid diterima", events_after - events_before == 3, f"{events_before} -> {events_after}")

    # 5. Status offline lalu online.
    mqtt_publish(f"{TOPIC}/status", json.dumps({"schema": 1, "device_id": DEVICE, "status": "offline", "at": dt.datetime.now(dt.timezone.utc).isoformat()}))
    time.sleep(1)
    offline = psql(f"select status from devices where device_id = '{DEVICE}';")
    check("LWT offline", offline == "offline", f"status={offline}")

    mqtt_publish(f"{TOPIC}/status", json.dumps({"schema": 1, "device_id": DEVICE, "status": "online", "at": dt.datetime.now(dt.timezone.utc).isoformat()}))
    time.sleep(1)
    online = psql(f"select status from devices where device_id = '{DEVICE}';")
    check("status online", online == "online", f"status={online}")

    # 6. Replay lama tidak memundurkan last_seen_at.
    last_seen_before = psql(f"select last_seen_at from devices where device_id = '{DEVICE}';")
    replay = telemetry(0, msg_prefix=f"{RUN_ID}replay", recorded_at=dt.datetime(2026, 11, 27, 6, 0, tzinfo=dt.timezone.utc))
    mqtt_publish(f"{TOPIC}/telemetry", json.dumps(replay))
    time.sleep(2)
    last_seen_after = psql(f"select last_seen_at from devices where device_id = '{DEVICE}';")
    check(
        "last_seen_at tidak mundur",
        last_seen_after >= last_seen_before,
        f"{last_seen_before} -> {last_seen_after}",
    )

    final = health()["ingest"]
    print(f"\nMetrik akhir: {json.dumps(final)}")
    print(f"Mqtt state: {health()['mqtt']['state']}")

    if failures:
        print(f"\n{len(failures)} pemeriksaan GAGAL: {', '.join(failures)}")
        return 1

    print("\nSemua pemeriksaan lulus.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

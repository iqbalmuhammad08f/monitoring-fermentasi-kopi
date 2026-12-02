#!/usr/bin/env python3
"""Verifikasi CHECKPOINT A (M3.1–M3.3) tanpa frontend.

Membuktikan jalur yang menjadi blocker M3:
  1. telemetry palsu lewat MQTT -> event `reading.created` sampai ke klien WS;
  2. `PUT /api/config` -> published retained -> `config/ack` -> applied;
  3. `POST /api/valve` -> publish `command` -> `command/ack` -> HTTP 200;
  4. error code: 400 VALIDATION_ERROR, 429 RATE_LIMITED, 409 DEVICE_OFFLINE,
     504 COMMAND_TIMEOUT (dilewati otomatis bila alat asli menjawab — itu benar).

Jalankan: `python3 tools/verify-m3-realtime.py`.
Broker diakses lewat `podman exec` karena mosquitto_sub/pub tidak ada di host.
Klien WebSocket memakai stdlib saja (tanpa dependency baru).
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import socket
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request

API = os.environ.get("API_BASE", "http://localhost:3000/api")
WS_HOST = os.environ.get("WS_HOST", "localhost")
WS_PORT = int(os.environ.get("WS_PORT", "3000"))
BROKER_CONTAINER = os.environ.get("BROKER_CONTAINER", "kopi-mosquitto")
DEVICE_ID = os.environ.get("DEVICE_ID", "fermenter-01")
PREFIX = os.environ.get("MQTT_TOPIC_PREFIX", "kopi/v1")

failures: list[str] = []
skipped: list[str] = []
checks = 0


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    path = os.path.join(root, ".env")
    if not os.path.exists(path):
        return env
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"')
    return env


ENV = load_env()
API_USER = ENV.get("MQTT_USERNAME", "kopi-api")
API_PASS = ENV.get("MQTT_PASSWORD", "")
DEVICE_PASS = ENV.get("MQTT_DEVICE_PASSWORD", "")


def check(name: str, ok: bool, detail: str = "") -> None:
    global checks
    checks += 1
    print(f"[{'OK ' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))
    if not ok:
        failures.append(name)


def skip(name: str, detail: str = "") -> None:
    global checks
    checks += 1
    print(f"[SKIP] {name}" + (f" — {detail}" if detail else ""))
    skipped.append(name)


def http(method: str, path: str, body: dict | None = None, timeout: float = 20) -> tuple[int, dict]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        API + path, data=data, method=method, headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def iso_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def broker_pub(topic: str, payload: str | dict, user: str, password: str, retain: bool = False) -> None:
    body = payload if isinstance(payload, str) else json.dumps(payload)
    cmd = [
        "podman", "exec", BROKER_CONTAINER, "mosquitto_pub", "-h", "127.0.0.1",
        "-u", user, "-P", password, "-t", topic, "-q", "1", "-m", body,
    ]
    if retain:
        cmd.append("-r")
    subprocess.run(cmd, check=True, capture_output=True)


def broker_sub_process(topic: str, user: str, password: str, wait: int = 12) -> subprocess.Popen:
    cmd = [
        "podman", "exec", BROKER_CONTAINER, "mosquitto_sub", "-h", "127.0.0.1",
        "-u", user, "-P", password, "-t", topic, "-q", "1", "-C", "1", "-W", str(wait),
    ]
    return subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)


class WsClient:
    """Klien socket.io minimal lewat engine.io long-polling (tanpa dependency).

    Upgrade ke WebSocket tidak diperlukan untuk membuktikan event sampai:
    engine.io polling memakai POST untuk kirim dan GET untuk terima, persis
    yang dipakai socket.io-client saat WS diblokir jaringan.
    """

    def __init__(self) -> None:
        self.sid: str | None = None
        self.events: list[dict] = []
        self.queue: list[dict] = []
        self.base = f"http://{WS_HOST}:{WS_PORT}/ws/"

    def _url(self, **params: str) -> str:
        query = "&".join(f"{k}={v}" for k, v in {"EIO": "4", "transport": "polling", **params}.items())
        return f"{self.base}?{query}"

    def connect(self, timeout: float = 10) -> None:
        with urllib.request.urlopen(self._url(), timeout=timeout) as resp:
            raw = resp.read().decode()
        packet = json.loads(raw.split("\n", 1)[0][1:])
        self.sid = packet["sid"]
        self.send("40")
        self.send("42" + json.dumps(["subscribe", {"device_id": DEVICE_ID}]))

    def send(self, text: str) -> None:
        req = urllib.request.Request(
            self._url(sid=self.sid or ""), data=text.encode(), method="POST",
            headers={"Content-Type": "text/plain;charset=UTF-8"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            resp.read()

    def _poll(self) -> list[tuple[str, object]]:
        with urllib.request.urlopen(self._url(sid=self.sid or ""), timeout=10) as resp:
            raw = resp.read().decode()
        out: list[tuple[str, object]] = []
        # Engine.IO v4 memisahkan beberapa paket dalam satu payload polling
        # dengan karakter record separator 0x1e (BUKAN newline). Salah pisah
        # membuat event kedua dalam satu poll gagal di-parse.
        for line in raw.split("\x1e"):
            if line.startswith("42"):
                payload = json.loads(line[2:])
                out.append((payload[0], payload[1] if len(payload) > 1 else None))
            elif line.startswith("2"):
                self.send("3")  # ping -> pong
        return out

    def read_until(self, event_name: str, timeout: float = 8.0) -> dict | None:
        # Event lain yang datang dalam poll yang sama diantrekan, bukan dibuang:
        # satu payload engine.io bisa berisi `command.updated` + `valve.changed`.
        for index, item in enumerate(self.queue):
            if item["name"] == event_name:
                del self.queue[index]
                return item["data"]  # type: ignore[return-value]
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                packets = self._poll()
            except (urllib.error.URLError, TimeoutError, OSError):
                time.sleep(0.1)
                continue
            # Semua paket dari satu poll disimpan dulu; jangan berhenti di
            # paket pertama atau event berikutnya dalam payload yang sama hilang.
            for name, data in packets:
                self.queue.append({"name": name, "data": data})
                self.events.append({"name": name, "data": data})
            for index, item in enumerate(self.queue):
                if item["name"] == event_name:
                    del self.queue[index]
                    return item["data"]  # type: ignore[return-value]
        return None

    def read_until_where(self, event_name: str, predicate, timeout: float = 8.0) -> dict | None:
        """Seperti read_until, tetapi menunggu event dengan predikat tertentu.

        Dibutuhkan `config.updated`: satu PUT menghasilkan dua event (pending
        lalu applied), dan yang diuji adalah yang terakhir.
        """
        deadline = time.time() + timeout
        found: dict | None = None
        while time.time() < deadline:
            for index in range(len(self.queue) - 1, -1, -1):
                item = self.queue[index]
                if item["name"] == event_name and predicate(item["data"]):
                    found = item["data"]  # type: ignore[assignment]
                    del self.queue[index]
                    return found
            try:
                packets = self._poll()
            except (urllib.error.URLError, TimeoutError, OSError):
                time.sleep(0.1)
                continue
            for name, data in packets:
                self.queue.append({"name": name, "data": data})
                self.events.append({"name": name, "data": data})
            for index in range(len(self.queue) - 1, -1, -1):
                item = self.queue[index]
                if item["name"] == event_name and predicate(item["data"]):
                    found = item["data"]  # type: ignore[assignment]
                    del self.queue[index]
                    return found
        return found

    def close(self) -> None:
        pass


def set_online() -> None:
    broker_pub(
        f"{PREFIX}/{DEVICE_ID}/event",
        {"schema": 1, "type": "heartbeat", "device_id": DEVICE_ID, "at": iso_now(),
         "uptime_s": 1, "free_heap": 100000, "buffer_pending": 0},
        DEVICE_ID, DEVICE_PASS,
    )


def main() -> int:
    print("=== CHECKPOINT A — M3.1 realtime, M3.2 config, M3.3 katup ===\n")

    status, health = http("GET", "/health")
    check("API sehat", status == 200 and health.get("mqtt", {}).get("state") == "connected",
          f"HTTP {status} mqtt={health.get('mqtt', {}).get('state')}")
    topics = health.get("mqtt", {}).get("topics", [])
    check("blocker M3.2: subscribe `config/ack` aktif", f"{PREFIX}/+/config/ack" in topics)
    check("blocker M3.2: subscribe `command/ack` aktif", f"{PREFIX}/+/command/ack" in topics)

    # ------------------------------------------------------------------ M3.1
    client: WsClient | None = None
    try:
        client = WsClient()
        client.connect()
        ws_ok = True
    except Exception as err:  # noqa: BLE001
        print(f"WebSocket gagal: {err}")
        ws_ok = False
        client = None
    check("M3.1 gateway `/ws` menerima koneksi + subscribe", ws_ok)

    if client:
        msg_id = f"{DEVICE_ID}:verify:{secrets.token_hex(4)}"
        started = time.time()
        broker_pub(
            f"{PREFIX}/{DEVICE_ID}/telemetry",
            {
                "schema": 1, "msg_id": msg_id, "device_id": DEVICE_ID,
                "recorded_at": iso_now(), "time_synced": True, "buffered": False,
                "seq": 999999, "firmware": "1.1.0",
                "sensors": {"suhu_must_c": 27.5, "suhu_udara_c": 28.1, "kelembaban_pct": 80.0,
                            "ph": 4.6, "ethanol_mg_l": 0.4},
                "raw": {"ph_v": 2.8, "mq3_v": 0.26},
                "valve": {"state": "closed", "mode": "auto"},
                "health": {"rssi": -60, "uptime_s": 1, "free_heap": 100000, "buffer_pending": 0},
            },
            DEVICE_ID, DEVICE_PASS,
        )
        event = client.read_until("reading.created", timeout=8)
        elapsed = time.time() - started
        check("M3.1 `reading.created` sampai ke klien WS < 1 detik",
              event is not None and event.get("msg_id") == msg_id and elapsed < 1.0,
              f"{elapsed:.2f}s msg_id={event.get('msg_id') if event else None}")
        if event:
            check("payload WS = ReadingPoint (tanpa dev_id/ts/tmp)",
                  {"recorded_at", "sensors", "raw", "valve", "health"} <= set(event))
            check("nilai tidak ada tetap null (aux_v0 null, ph 4.6)",
                  event["raw"]["aux_v0"] is None and event["sensors"]["ph"] == 4.6)
            check("dua suhu berbeda dipetakan terpisah",
                  event["sensors"]["suhu_must_c"] == 27.5 and event["sensors"]["suhu_udara_c"] == 28.1)

    # --------------------------------------------------------- DEVICE_OFFLINE
    broker_pub(f"{PREFIX}/{DEVICE_ID}/status", "offline", DEVICE_ID, DEVICE_PASS, retain=True)
    time.sleep(1.0)
    status, body = http("POST", "/valve", {"action": "open"})
    check("alat offline -> 409 DEVICE_OFFLINE tanpa publish",
          status == 409 and body.get("error", {}).get("code") == "DEVICE_OFFLINE",
          f"HTTP {status} {body.get('error', {}).get('code')}")
    set_online()
    time.sleep(1.2)

    # ---------------------------------------------------- validasi input HTTP
    status, body = http("POST", "/valve", {"action": "pipe"})
    check("action tidak dikenal -> 400 VALIDATION_ERROR",
          status == 400 and body.get("error", {}).get("code") == "VALIDATION_ERROR",
          f"HTTP {status}")

    # ------------------------------------------------------- RATE_LIMITED 429
    slow = subprocess.Popen(
        ["curl", "-s", "-o", "/tmp/valve-slow.json", "-w", "%{http_code}", "-X", "POST",
         API + "/valve", "-H", "Content-Type: application/json",
         "-d", json.dumps({"action": "open", "duration_s": 3})],
        stdout=subprocess.PIPE, text=True,
    )
    time.sleep(0.3)
    status, body = http("POST", "/valve", {"action": "close"})
    check("perintah kedua < 2 detik -> 429 RATE_LIMITED",
          status == 429 and body.get("error", {}).get("code") == "RATE_LIMITED",
          f"HTTP {status} {body.get('error', {}).get('code')}")

    # ------------------------------------------------------ COMMAND_TIMEOUT
    # Timeout hanya bisa diuji bila alat TIDAK menjawab. Bila alat asli sedang
    # online, ia akan meng-ACK dalam ~1-3 detik — itu perilaku yang benar, jadi
    # pemeriksaan ini ditandai SKIP, bukan gagal, agar hasil uji jujur.
    out, _ = slow.communicate(timeout=25)
    answered = out.strip() == "200"
    if answered:
        skip(
            "tanpa ACK dalam 10 detik -> 504 COMMAND_TIMEOUT",
            "alat asli menjawab 200 applied; timeout diuji saat alat tidak menjawab",
        )
    else:
        check("tanpa ACK dalam 10 detik -> 504 COMMAND_TIMEOUT", out.strip() == "504",
              f"HTTP {out.strip()}")

    # ---------------------------------------------------------------- M3.2
    status, current = http("GET", "/config")
    base_version = current["version"]
    status, body = http("PUT", "/config", {"valve": {"close_threshold": 0.55}})
    check("PUT /api/config valid -> 200 pending + version+1",
          status == 200 and body.get("status") == "pending" and body.get("version") == base_version + 1,
          f"HTTP {status} v{body.get('version')} {body.get('status')}")
    saved_version = body.get("version")

    cases = [
        ("open<=close", {"valve": {"open_threshold": 0.4, "close_threshold": 0.6}}, "valve.open_threshold"),
        ("purge>max_open", {"valve": {"fallback_purge": {"duration_s": 500}}}, "valve.fallback_purge.duration_s"),
        ("max_open<10", {"valve": {"max_open_s": 5}}, "valve.max_open_s"),
        ("|V1-V2|<0.05", {"calibration": {"ph": {"v1": 3.0, "v2": 3.01}}}, "calibration.ph.v2"),
        ("pH1=pH2", {"calibration": {"ph": {"ph1": 7.0, "ph2": 7.0}}}, "calibration.ph.ph2"),
        ("ph_min>=ph_max", {"thresholds": {"ph_min": 6, "ph_max": 5}}, "thresholds.ph_min"),
        ("rh_min>=rh_max", {"thresholds": {"kelembaban_min": 95, "kelembaban_max": 90}}, "thresholds.kelembaban_min"),
        ("rl=0", {"calibration": {"mq3": {"rl_kohm": 0}}}, "calibration.mq3.rl_kohm"),
    ]
    for label, payload, field in cases:
        status, body = http("PUT", "/config", payload)
        details = body.get("error", {}).get("details", [])
        check(f"tolak config {label} -> 400 + field {field}",
              status == 400 and body.get("error", {}).get("code") == "VALIDATION_ERROR"
              and any(d.get("field") == field for d in details),
              f"HTTP {status} {[d.get('field') for d in details]}")

    # Config tersimpan walau alat offline + retained di broker.
    # Backend hanya boleh MENULIS config; membaca retained harus sebagai device.
    retained = broker_sub_process(f"{PREFIX}/{DEVICE_ID}/config", DEVICE_ID, DEVICE_PASS, wait=6)
    out, _ = retained.communicate(timeout=10)
    check("config dipublish RETAINED (tersimpan saat alat offline)", bool(out.strip()),
          out.strip()[:70] + "…")

    # ACK dari alat.
    broker_pub(
        f"{PREFIX}/{DEVICE_ID}/config/ack",
        {"schema": 1, "device_id": DEVICE_ID, "version": saved_version,
         "status": "applied", "reason": "", "applied_at": iso_now()},
        DEVICE_ID, DEVICE_PASS,
    )
    time.sleep(1.0)
    status, cfg = http("GET", "/config")
    check("config/ack -> status applied (ACK 3 level diterima)",
          cfg.get("status") == "applied" and cfg.get("version") == saved_version,
          f"v{cfg.get('version')} {cfg.get('status')}")

    broker_pub(
        f"{PREFIX}/{DEVICE_ID}/config/ack",
        {"schema": 1, "device_id": DEVICE_ID, "version": saved_version - 5,
         "status": "rejected", "reason": "stale", "applied_at": iso_now()},
        DEVICE_ID, DEVICE_PASS,
    )
    time.sleep(0.8)
    status, cfg = http("GET", "/config")
    check("config/ack versi basi diabaikan", cfg.get("status") == "applied",
          f"v{cfg.get('version')} {cfg.get('status')}")

    # ---------------------------------------------------------------- M3.3
    set_online()
    time.sleep(2.3)

    # Backend hanya boleh MENULIS command; untuk membaca harus sebagai device.
    subscriber = broker_sub_process(f"{PREFIX}/{DEVICE_ID}/command", DEVICE_ID, DEVICE_PASS, wait=10)
    time.sleep(1.6)
    proc = subprocess.Popen(
        ["curl", "-s", "-w", "\n%{http_code}", "-X", "POST", API + "/valve",
         "-H", "Content-Type: application/json",
         "-d", json.dumps({"action": "open", "duration_s": 8})],
        stdout=subprocess.PIPE, text=True,
    )
    raw_command, _ = subscriber.communicate(timeout=15)
    try:
        command = json.loads(raw_command)
    except json.JSONDecodeError:
        command = {}
    check("POST /api/valve mempublish payload §12.3",
          {"schema", "command_id", "type", "issued_at", "expires_at", "params"} <= set(command)
          and command.get("type") == "valve_open",
          json.dumps(command)[:90] + "…")
    if command.get("expires_at") and command.get("issued_at"):
        fmt = "%Y-%m-%dT%H:%M:%S"
        try:
            delta = (time.mktime(time.strptime(command["expires_at"][:19], fmt))
                     - time.mktime(time.strptime(command["issued_at"][:19], fmt)))
            check("expires_at = issued_at + 60 detik", 55 <= delta <= 65, f"{delta:.0f}s")
        except ValueError:
            check("expires_at = issued_at + 60 detik", False, "format waktu tidak terbaca")

    if command.get("command_id"):
        broker_pub(
            f"{PREFIX}/{DEVICE_ID}/command/ack",
            {"command_id": command["command_id"], "status": "applied",
             "applied_at": iso_now(), "valve_state": "open", "error": None},
            DEVICE_ID, DEVICE_PASS,
        )

    stdout, _ = proc.communicate(timeout=15)
    body_text, _, code = stdout.rpartition("\n")
    parsed = json.loads(body_text or "{}")
    check("command/ack -> HTTP 200 applied + valve_state open",
          code.strip() == "200" and parsed.get("status") == "applied"
          and parsed.get("valve_state") == "open",
          f"HTTP {code.strip()} {json.dumps(parsed)[:90]}")

    if client:
        for name in ("command.updated", "valve.changed"):
            ev = client.read_until(name, timeout=4)
            check(f"event `{name}` sampai ke klien WS", ev is not None,
                  json.dumps(ev)[:90] if ev else "")
        check("tidak ada event WS bernama lama (state IDLE/EXHAUST)",
              all("IDLE" not in json.dumps(e["data"]) for e in client.events))
        client.close()

    print("\n=== Ringkasan ===")
    passed = checks - len(failures) - len(skipped)
    print(f"{passed}/{checks - len(skipped)} pemeriksaan OK"
          + (f" ({len(skipped)} dilewati)" if skipped else ""))
    if skipped:
        print("Dilewati:")
        for name in skipped:
            print(f"  - {name}")
    if failures:
        print("Gagal:")
        for name in failures:
            print(f"  - {name}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

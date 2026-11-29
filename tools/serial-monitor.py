#!/usr/bin/env python3
"""Baca serial ESP32 tanpa `arduino-cli monitor` (mesin ini tidak menghasilkan output).

Skrip membuka /dev/ttyUSB0 115200 raw, melakukan reset lewat DTR/RTS dengan
urutan yang benar:

    DTR deassert -> RTS assert -> tidur 0.2 s -> RTS deassert

Urutan salah membuat board masuk download mode (bukan menjalankan firmware).

Pemakaian:
    python3 tools/serial-monitor.py                # baca 20 detik
    python3 tools/serial-monitor.py 60             # baca 60 detik
    printf 'STATUS\\n' | python3 tools/serial-monitor.py 15   # kirim perintah
    python3 tools/serial-monitor.py 20 /dev/ttyACM0
    python3 tools/serial-monitor.py 600 --no-reset   # pantau tanpa reset

Baris dari stdin dikirim satu per satu, 1 detik setelah baris sebelumnya.
"""

import fcntl
import os
import select
import struct
import sys
import termios
import time

TIOCMBIS = 0x5416
TIOCMBIC = 0x5417
TIOCM_DTR = 0x002
TIOCM_RTS = 0x004
BAUD = termios.B115200


def reset_board(fd: int) -> None:
    fcntl.ioctl(fd, TIOCMBIC, struct.pack("I", TIOCM_RTS | TIOCM_DTR))
    time.sleep(0.2)
    fcntl.ioctl(fd, TIOCMBIS, struct.pack("I", TIOCM_RTS))
    time.sleep(0.2)
    fcntl.ioctl(fd, TIOCMBIC, struct.pack("I", TIOCM_RTS))


def main() -> int:
    # --no-reset: JANGAN tarik DTR/RTS. Wajib untuk memantau alat yang sudah
    # berjalan (soak test / memburu reboot): reset akan menghapus bukti crash
    # dan memulai ulang uptime, sehingga justru menyamarkan masalah.
    args = [a for a in sys.argv[1:] if a != "--no-reset"]
    no_reset = len(args) != len(sys.argv) - 1
    duration = float(args[0]) if len(args) > 0 else 20.0
    port = args[1] if len(args) > 1 else "/dev/ttyUSB0"
    commands = [] if sys.stdin.isatty() else [ln.strip() for ln in sys.stdin if ln.strip()]

    fd = os.open(port, os.O_RDWR | os.O_NOCTTY)
    attrs = termios.tcgetattr(fd)
    attrs[0] = 0
    attrs[1] = 0
    attrs[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
    attrs[3] = 0
    attrs[4] = BAUD
    attrs[5] = BAUD
    termios.tcsetattr(fd, termios.TCSANOW, attrs)

    if no_reset:
        # Biarkan board berjalan; hanya bersihkan data basi di buffer driver.
        termios.tcflush(fd, termios.TCIFLUSH)
    else:
        reset_board(fd)

    start = time.time()
    idx = 0
    next_cmd_at = 1.5 if commands else None

    # Tulis LANGSUNG per potongan, bukan menumpuk di buffer lalu dicetak di
    # akhir. Versi lama menahan seluruh output sampai proses selesai, sehingga
    # `> file.log` tetap kosong selama pemantauan panjang (soak/uji reboot) —
    # dan bukti crash baru terlihat setelah 30 menit, bukan saat terjadi.
    def emit(chunk: bytes) -> None:
        sys.stdout.write(chunk.decode("utf-8", "replace"))
        sys.stdout.flush()

    while time.time() - start < duration:
        now = time.time() - start
        if next_cmd_at is not None and idx < len(commands) and now >= next_cmd_at:
            os.write(fd, (commands[idx] + "\n").encode())
            idx += 1
            next_cmd_at = now + 1.0
        ready, _, _ = select.select([fd], [], [], 0.2)
        if not ready:
            continue
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        emit(chunk)

    os.close(fd)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

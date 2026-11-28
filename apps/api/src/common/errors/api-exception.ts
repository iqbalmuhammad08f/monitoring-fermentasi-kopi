import { HttpException } from '@nestjs/common';
import type { ApiErrorDetail } from './api-error';

/**
 * Exception dengan kode error eksplisit (CONVENTIONS §4).
 *
 * `HttpException` biasa hanya membawa status, sehingga status 409 otomatis
 * dipetakan ke `CONFLICT` — padahal katup butuh `DEVICE_OFFLINE`. Kelas ini
 * membawa `code` dan `details` agar `AllExceptionsFilter` memakainya apa adanya.
 */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorDetail[] = [],
  ) {
    super({ code, message, details }, status);
  }
}

export function validationError(message: string, details: ApiErrorDetail[] = []): ApiException {
  return new ApiException(400, 'VALIDATION_ERROR', message, details);
}

export function deviceOfflineError(deviceId: string): ApiException {
  return new ApiException(
    409,
    'DEVICE_OFFLINE',
    `Alat ${deviceId} sedang offline. Perintah tidak dikirim.`,
  );
}

export function rateLimitedError(retryAfterS: number): ApiException {
  return new ApiException(
    429,
    'RATE_LIMITED',
    `Terlalu cepat. Tunggu ${retryAfterS} detik sebelum mengirim perintah lagi.`,
    [{ field: 'action', issue: `minimum 2 detik antar perintah` }],
  );
}

export function commandTimeoutError(commandId: string): ApiException {
  return new ApiException(
    504,
    'COMMAND_TIMEOUT',
    'Perintah tidak dikonfirmasi alat dalam 10 detik.',
    [{ field: 'command_id', issue: commandId }],
  );
}

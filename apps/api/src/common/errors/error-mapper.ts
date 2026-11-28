import type { HttpException } from '@nestjs/common';
import { ApiErrorCode, type ApiErrorBody } from './api-error';

/** Peta status HTTP → kode error sesuai CONVENTIONS §4. */
const CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_ERROR',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  503: 'DEVICE_OFFLINE',
  504: 'COMMAND_TIMEOUT',
};

export function codeForStatus(status: number): ApiErrorCode {
  return CODE_BY_STATUS[status] ?? 'INTERNAL_ERROR';
}

/**
 * Ubah exception apa pun menjadi body error konsisten:
 * `{ error: { code, message, details } }`.
 *
 * Detail validasi class-validator (array pesan string) diubah ke bentuk
 * `{field, issue}` seperti contoh di CONVENTIONS §4. Stack trace tidak pernah
 * dikirim ke klien.
 */
export function toErrorBody(exception: unknown): { status: number; body: ApiErrorBody } {
  if (isHttpException(exception)) {
    const status = exception.getStatus();
    const response = exception.getResponse();

    if (typeof response === 'string') {
      return {
        status,
        body: { error: { code: codeForStatus(status), message: response, details: [] } },
      };
    }

    const payload = response as { message?: string | string[]; error?: string; code?: ApiErrorCode };
    const rawDetails = Array.isArray(payload.message)
      ? payload.message
      : typeof payload.message === 'string' && payload.message !== exception.message
        ? [payload.message]
        : [];

    return {
      status,
      body: {
        error: {
          code: payload.code ?? codeForStatus(status),
          message: Array.isArray(payload.message)
            ? 'Validasi gagal'
            : (payload.message ?? exception.message),
          details: rawDetails.map(toDetail),
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Terjadi kesalahan internal',
        details: [],
      },
    },
  };
}

function toDetail(message: string): { field: string; issue: string } {
  // class-validator menghasilkan "property must be ..." / "property.field ...".
  const [field, ...rest] = message.split(' ');
  return { field: field || 'unknown', issue: rest.join(' ') || message };
}

function isHttpException(exception: unknown): exception is HttpException {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'getStatus' in exception &&
    typeof (exception as { getStatus: unknown }).getStatus === 'function'
  );
}

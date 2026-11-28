import type { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiErrorCode, type ApiErrorBody, type ApiErrorDetail } from './api-error';

/** Peta status HTTP → kode error sesuai CONVENTIONS §4. */
const CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_ERROR',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  503: 'DEVICE_OFFLINE',
  504: 'COMMAND_TIMEOUT',
};

/**
 * Kode Prisma yang berarti database tidak dapat dijangkau / belum siap.
 * Driver adapter meneruskan kode error `pg` apa adanya (`ECONNREFUSED`), bukan
 * selalu P100x seperti mesin query Prisma lama.
 */
const DB_UNAVAILABLE_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2021',
  'P2022',
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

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

    const payload = response as {
      message?: string | string[];
      error?: string;
      code?: ApiErrorCode;
      details?: ApiErrorDetail[];
    };

    // `ApiException` membawa details terstruktur; class-validator hanya pesan
    // string yang perlu dipecah menjadi {field, issue}.
    if (Array.isArray(payload.details)) {
      return {
        status,
        body: {
          error: {
            code: payload.code ?? codeForStatus(status),
            message: typeof payload.message === 'string' ? payload.message : exception.message,
            details: payload.details,
          },
        },
      };
    }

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

  // Database tidak terjangkau bukan kesalahan klien: 503 + pesan yang jujur,
  // tanpa membocorkan connection string.
  if (isDatabaseUnavailable(exception)) {
    return {
      status: 503,
      body: {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Database tidak dapat dijangkau. Periksa container postgres dan DATABASE_URL.',
          details: [],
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

function isDatabaseUnavailable(exception: unknown): boolean {
  if (exception instanceof Prisma.PrismaClientInitializationError) return true;
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    return DB_UNAVAILABLE_CODES.has(exception.code);
  }
  // Pool `pg` melempar error tanpa kode Prisma saat koneksi ditolak.
  if (exception instanceof Error) {
    return /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Connection terminated|connect ECONN/i.test(exception.message);
  }
  return false;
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

/**
 * Penjaga drift OpenAPI.
 *
 * Membandingkan path/method yang ADA DI KODE (controller Nest) dengan yang
 * DIDOKUMENTASIKAN di `src/modules/docs/openapi.document.ts`.
 *
 * Kenapa tidak bootstrap Nest sungguhan?
 *   - `NestFactory.create` akan membuka koneksi PostgreSQL dan MQTT. Skrip ini
 *     harus bisa jalan di mesin tanpa infrastruktur (dan di CI), jadi cukup
 *     membaca metadata decorator lewat `reflect-metadata`.
 *   - Yang diperiksa hanya hal yang paling mudah basi: daftar route. Bentuk
 *     body/respons tetap ditanggung review manusia.
 *
 * Cara menghitung path lengkap:
 *   prefix global `api` (main.ts) + `@Controller('x')` + `@Get('y')`
 *   + path parameter `:id` dinormalisasi menjadi `{id}` gaya OpenAPI.
 *
 * Jalankan: `npm run openapi:check`
 */
import 'reflect-metadata';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { OPENAPI_DOCUMENT } from '../src/modules/docs/openapi.document';
import type { PathItemObject } from '../src/modules/docs/openapi-types';

/** Sama dengan `app.setGlobalPrefix('api')` di `src/main.ts`. */
const GLOBAL_PREFIX = 'api';

/**
 * Modul dokumentasi sendiri sengaja tidak diverifikasi: halaman `/api/docs`
 * adalah alat bantu, bukan bagian kontrak API yang dipakai dashboard/alat.
 * Mengecualikannya juga mencegah dokumen mendokumentasikan dirinya sendiri.
 */
const EXCLUDED_CONTROLLER_DIRS = ['modules/docs'];

/** Metode HTTP yang didukung skrip ini (cukup untuk proyek ini). */
const METHODS: Record<number, keyof PathItemObject> = {
  [RequestMethod.GET]: 'get',
  [RequestMethod.POST]: 'post',
  [RequestMethod.PUT]: 'put',
  [RequestMethod.PATCH]: 'patch',
  [RequestMethod.DELETE]: 'delete',
  [RequestMethod.OPTIONS]: 'options',
  [RequestMethod.HEAD]: 'head',
};

interface Route {
  method: string;
  path: string;
  source: string;
}

/** Ubah `:param` menjadi `{param}` agar sebanding dengan OpenAPI. */
function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function joinPath(...parts: string[]): string {
  const segments = parts
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter((part) => part.length > 0);
  return `/${segments.join('/')}`;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else if (entry.endsWith('.controller.ts')) {
      out.push(full);
    }
  }
  return out;
}

function isExcluded(file: string, srcDir: string): boolean {
  const rel = relative(srcDir, file).split(sep).join('/');
  return EXCLUDED_CONTROLLER_DIRS.some((dir) => rel.startsWith(`${dir}/`));
}

/**
 * Ambil route dari setiap kelas dengan decorator `@Controller`.
 *
 * Controller Nest adalah class; decorator menempelkan metadata pada objek
 * class-nya. Kita impor modulnya lewat `require` dinamis agar semua decorator
 * tereksekusi (efek samping import), lalu membaca metadata.
 */
async function collectRoutes(): Promise<Route[]> {
  const srcDir = join(__dirname, '..', 'src');
  const files = walk(srcDir);
  const routes: Route[] = [];

  for (const file of files) {
    if (isExcluded(file, srcDir)) continue;
    // `require` (bukan import statis) supaya tiap file bisa dievaluasi saat itu
    // juga tanpa menulis daftar import manual.
    const module_ = require(file) as Record<string, unknown>;
    for (const exported of Object.values(module_)) {
      if (typeof exported !== 'function') continue;
      const controllerPath = Reflect.getMetadata(PATH_METADATA, exported) as string | undefined;
      if (controllerPath === undefined) continue;

      const prototype = (exported as { prototype: object }).prototype;
      for (const propertyName of Object.getOwnPropertyNames(prototype)) {
        if (propertyName === 'constructor') continue;
        const handler = (prototype as Record<string, unknown>)[propertyName];
        if (typeof handler !== 'function') continue;

        const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        const method = requestMethod === undefined ? undefined : METHODS[requestMethod];
        if (!method) continue;

        const handlerPath = (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) ?? '';
        routes.push({
          method,
          path: toOpenApiPath(joinPath(GLOBAL_PREFIX, controllerPath, handlerPath)),
          source: relative(srcDir, file).split(sep).join('/'),
        });
      }
    }
  }

  return routes;
}

function documentedRoutes(): Route[] {
  const routes: Route[] = [];
  for (const [path, item] of Object.entries(OPENAPI_DOCUMENT.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!operation) continue;
      routes.push({ method, path, source: 'openapi.document.ts' });
    }
  }
  return routes;
}

function key(route: Route): string {
  return `${route.method.toUpperCase()} ${route.path}`;
}

async function main(): Promise<void> {
  const actual = await collectRoutes();
  const documented = documentedRoutes();

  const actualKeys = new Map(actual.map((route) => [key(route), route]));
  const documentedKeys = new Map(documented.map((route) => [key(route), route]));

  const missing = [...actualKeys.values()].filter((route) => !documentedKeys.has(key(route)));
  const extra = [...documentedKeys.values()].filter((route) => !actualKeys.has(key(route)));

  if (missing.length === 0 && extra.length === 0) {
    console.log(`OpenAPI sinkron: ${actualKeys.size} route cocok dengan dokumen.`);
    return;
  }

  if (missing.length > 0) {
    console.error('\nRoute ADA DI KODE tetapi TIDAK DIDOKUMENTASIKAN:');
    for (const route of missing) {
      console.error(`  - ${key(route)}  (${route.source})`);
    }
  }

  if (extra.length > 0) {
    console.error('\nPath DIDOKUMENTASIKAN tetapi TIDAK ADA DI KODE:');
    for (const route of extra) {
      console.error(`  - ${key(route)}  (${route.source})`);
    }
  }

  console.error('\nPerbarui src/modules/docs/openapi.document.ts lalu jalankan ulang.');
  process.exitCode = 1;
}

void main();

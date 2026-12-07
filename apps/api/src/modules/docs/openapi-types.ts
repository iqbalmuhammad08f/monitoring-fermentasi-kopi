/**
 * Tipe minimal OpenAPI 3.1 yang dipakai dokumen statis `/api/docs`.
 *
 * Kenapa tidak memakai `@nestjs/swagger`?
 *   - Spesifikasi ini ditulis tangan (bukan digenerate dari DTO), jadi
 *     dependency runtime hanya akan menambah berat image tanpa dipakai.
 *   - Penampilnya juga statis (HTML dari `docs.html.ts`), bukan Swagger UI,
 *     sehingga tidak butuh `swagger-ui-dist`.
 *
 * Tipe di sini sengaja longgar untuk bagian schema (`SchemaObject`), tetapi
 * ketat untuk bagian yang sering salah: `paths`, `operationId`, `responses`,
 * dan `servers`. Dengan begitu objek dokumen tetap dicek TypeScript saat
 * build tanpa menyalin seluruh spesifikasi OpenAPI ke repo.
 */

/** Schema JSON apa pun. Lihat https://json-schema.org/draft/2020-12/. */
export type SchemaObject = Record<string, unknown>;

export interface MediaTypeObject {
  schema?: SchemaObject;
  example?: unknown;
  examples?: Record<string, { summary?: string; value: unknown }>;
}

export interface ParameterObject {
  name: string;
  in: 'query' | 'path' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema?: SchemaObject;
  example?: unknown;
}

export interface RequestBodyObject {
  description?: string;
  required?: boolean;
  content: Record<string, MediaTypeObject>;
}

export interface ResponseObject {
  description: string;
  content?: Record<string, MediaTypeObject>;
}

export interface OperationObject {
  tags?: string[];
  summary?: string;
  description?: string;
  operationId?: string;
  parameters?: ParameterObject[];
  requestBody?: RequestBodyObject;
  responses: Record<string, ResponseObject>;
}

/**
 * Satu path boleh berisi beberapa operasi (`get`, `put`, ...). Tipe ini tidak
 * memakai union method agar `paths['/api/config'].get` tetap mudah dibaca.
 */
export type PathItemObject = Partial<
  Record<'get' | 'put' | 'post' | 'patch' | 'delete' | 'head' | 'options', OperationObject>
>;

export interface InfoObject {
  title: string;
  version: string;
  description?: string;
}

export interface ServerObject {
  url: string;
  description?: string;
}

export interface TagObject {
  name: string;
  description?: string;
}

export interface ComponentsObject {
  schemas?: Record<string, SchemaObject>;
}

export interface OpenApiDocument {
  openapi: string;
  info: InfoObject;
  servers?: ServerObject[];
  tags?: TagObject[];
  paths: Record<string, PathItemObject>;
  components?: ComponentsObject;
}

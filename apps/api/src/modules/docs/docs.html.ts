/**
 * Penampil HTML statis untuk dokumen OpenAPI.
 *
 * Kenapa bukan Swagger UI/Redoc?
 *   - Keduanya perlu CDN atau menambah `swagger-ui-dist` ke image produksi,
 *     padahal halaman ini hanya hidup di mode non-produksi.
 *   - Halaman ini sengaja tanpa JavaScript: seluruh isi dirender di server
 *     dari objek spec. Tidak ada request keluar, jadi aman dibuka dari LAN
 *     atau VPS tanpa internet.
 *
 * Yang ditampilkan: info, daftar tag, contoh server, setiap operasi beserta
 * parameter/body, dan seluruh skema komponen. Cukup untuk dibaca manusia dan
 * untuk lampiran laporan.
 */

import type { OpenApiDocument, OperationObject, ParameterObject, ResponseObject, SchemaObject } from './openapi-types';

/** Escape teks agar aman dimasukkan ke HTML. */
function esc(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Escape JSON lalu ubah `**teks**` menjadi `<strong>` (markdown minimal). */
function richText(value: unknown): string {
  return esc(value)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br />');
}

function prettyJson(value: unknown): string {
  if (value === undefined) return '';
  return esc(JSON.stringify(value, null, 2));
}

/** Ringkas schema menjadi satu baris yang bisa dibaca (mis. `string | null`). */
function describeSchema(schema: SchemaObject | undefined): string {
  if (!schema) return '—';
  const ref = schema.$ref;
  if (typeof ref === 'string') return ref.replace('#/components/schemas/', '');
  if (schema.oneOf) return 'salah satu dari beberapa bentuk';
  const type = schema.type;
  if (Array.isArray(type)) return type.join(' | ');
  if (typeof type === 'string') {
    const format = typeof schema.format === 'string' ? ` (${schema.format})` : '';
    const enumValues = Array.isArray(schema.enum) ? ` · ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}` : '';
    return `${type}${format}${enumValues}`;
  }
  return 'objek';
}

function operationAnchor(method: string, path: string): string {
  return `${method}-${path}`.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function renderParameters(parameters: ParameterObject[] | undefined): string {
  if (!parameters || parameters.length === 0) return '';
  const rows = parameters
    .map(
      (p) => `
        <tr>
          <td><code>${esc(p.name)}</code>${p.required ? ' <span class="pill">wajib</span>' : ''}</td>
          <td>${esc(p.in)}</td>
          <td>${esc(describeSchema(p.schema))}</td>
          <td>${p.description ? richText(p.description) : '—'}</td>
        </tr>`,
    )
    .join('');
  return `
    <h4>Parameter</h4>
    <table>
      <thead><tr><th>Nama</th><th>Lokasi</th><th>Tipe</th><th>Keterangan</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderRequestBody(operation: OperationObject): string {
  const body = operation.requestBody;
  if (!body) return '';
  const media = Object.entries(body.content);
  const examples = media
    .flatMap(([, value]) => Object.entries(value.examples ?? {}).map(([name, example]) => ({ name, example })))
    .map(
      ({ name, example }) => `
        <details class="example">
          <summary>${esc(name)}${example.summary ? ` — ${esc(example.summary)}` : ''}</summary>
          <pre>${prettyJson(example.value)}</pre>
        </details>`,
    )
    .join('');

  const inline = media
    .flatMap(([, value]) => (value.example === undefined ? [] : [{ value }]))
    .map(({ value }) => `<h5>Contoh</h5><pre>${prettyJson(value)}</pre>`)
    .join('');

  const schemaLines = media
    .map(([type, value]) => `<div><span class="mono">${esc(type)}</span> → <span class="mono">${esc(describeSchema(value.schema))}</span></div>`)
    .join('');

  return `
    <h4>Request body${body.required ? ' <span class="pill">wajib</span>' : ''}</h4>
    ${body.description ? `<p>${richText(body.description)}</p>` : ''}
    <div class="schema-summary">${schemaLines}</div>
    ${inline}
    ${examples}`;
}

function renderResponses(responses: Record<string, ResponseObject>): string {
  const rows = Object.entries(responses)
    .map(([status, response]) => {
      const content = Object.entries(response.content ?? {});
      const blocks = content
        .map(([type, media]) => {
          const schema = media.schema ? `<div class="mono">${esc(describeSchema(media.schema))}</div>` : '';
          const examples = Object.entries(media.examples ?? {})
            .map(
              ([name, example]) => `
                <details class="example">
                  <summary>${esc(name)}${example.summary ? ` — ${esc(example.summary)}` : ''}</summary>
                  <pre>${prettyJson(example.value)}</pre>
                </details>`,
            )
            .join('');
          const example = media.example !== undefined ? `<pre>${prettyJson(media.example)}</pre>` : '';
          return `<div class="media"><span class="mono">${esc(type)}</span>${schema}${example}${examples}</div>`;
        })
        .join('');
      return `
        <tr>
          <td class="status s${status[0]}">${esc(status)}</td>
          <td>${richText(response.description)}${blocks}</td>
        </tr>`;
    })
    .join('');
  return `
    <h4>Respons</h4>
    <table class="responses">
      <thead><tr><th>Status</th><th>Keterangan</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderOperations(doc: OpenApiDocument): string {
  const sections: string[] = [];
  for (const tag of doc.tags ?? [{ name: 'Endpoint' }]) {
    const operations: string[] = [];
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const [method, operation] of Object.entries(item)) {
        if (!operation) continue;
        if (operation.tags && !operation.tags.includes(tag.name)) continue;
        const anchor = operationAnchor(method, path);
        operations.push(`
          <article id="${anchor}" class="operation">
            <header>
              <span class="method m-${esc(method)}">${esc(method.toUpperCase())}</span>
              <code class="path">${esc(path)}</code>
              <span class="opid">${esc(operation.operationId ?? '')}</span>
            </header>
            <h4>${esc(operation.summary ?? '')}</h4>
            ${operation.description ? `<p class="desc">${richText(operation.description)}</p>` : ''}
            ${renderParameters(operation.parameters)}
            ${renderRequestBody(operation)}
            ${renderResponses(operation.responses)}
          </article>`);
      }
    }
    if (operations.length === 0) continue;
    sections.push(`
      <section class="tag" id="tag-${esc(tag.name)}">
        <h2>${esc(tag.name)}</h2>
        ${tag.description ? `<p class="tag-desc">${richText(tag.description)}</p>` : ''}
        ${operations.join('')}
      </section>`);
  }
  return sections.join('');
}

function renderSchemas(doc: OpenApiDocument): string {
  const schemas = doc.components?.schemas;
  if (!schemas) return '';
  const items = Object.entries(schemas)
    .map(
      ([name, schema]) => `
        <details class="schema">
          <summary><code>${esc(name)}</code></summary>
          ${schema.description ? `<p>${richText(schema.description)}</p>` : ''}
          <pre>${prettyJson(schema)}</pre>
        </details>`,
    )
    .join('');
  return `
    <section class="tag" id="schemas">
      <h2>Skema</h2>
      <p class="tag-desc">Definisi objek yang dipakai bersama antar endpoint.</p>
      ${items}
    </section>`;
}

export function renderDocsHtml(doc: OpenApiDocument): string {
  const endpoints = Object.values(doc.paths).reduce(
    (total, item) => total + Object.values(item).filter(Boolean).length,
    0,
  );
  const servers = (doc.servers ?? [])
    .map((server) => `<li><code>${esc(server.url)}</code>${server.description ? ` — ${esc(server.description)}` : ''}</li>`)
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(doc.info.title)}</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #0f1215;
    --panel: #171b1f;
    --panel-2: #1e2429;
    --line: #2b333a;
    --text: #e6e8ea;
    --dim: #9aa4ad;
    --accent: #c98a4b;
    --ok: #3fb27f;
    --warn: #d9a441;
    --danger: #d96a6a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font: 15px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 32px 20px 80px; }
  h1 { font-size: 26px; margin: 0 0 6px; letter-spacing: -0.02em; }
  h2 { font-size: 19px; margin: 40px 0 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
  h4 { font-size: 14px; margin: 18px 0 6px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dim); }
  h5 { font-size: 12px; margin: 12px 0 4px; color: var(--dim); }
  p { margin: 8px 0; }
  a { color: var(--accent); }
  code, pre, .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  code { font-size: 0.92em; }
  pre {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 12px 14px;
    overflow-x: auto;
    font-size: 12.5px;
    margin: 6px 0 12px;
  }
  .meta { color: var(--dim); font-size: 13px; }
  .pill {
    display: inline-block;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 1px 8px;
    color: var(--dim);
    vertical-align: middle;
  }
  .toc { margin: 16px 0 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 8px; }
  .toc a {
    display: inline-block;
    border: 1px solid var(--line);
    background: var(--panel);
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 12.5px;
    text-decoration: none;
  }
  .operation {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px 18px;
    margin: 14px 0;
  }
  .operation > header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .method {
    font: 700 11px/1 ui-monospace, monospace;
    letter-spacing: 0.08em;
    padding: 5px 9px;
    border-radius: 5px;
    background: #24303a;
    color: #cfe3f2;
  }
  .m-get { background: #1f3a2c; color: #9fe3bd; }
  .m-post { background: #3a2f1c; color: #f0cd8b; }
  .m-put { background: #1f3346; color: #a8cdf0; }
  .path { font-size: 14.5px; font-weight: 600; }
  .opid { color: var(--dim); font-size: 11.5px; margin-left: auto; }
  .desc { color: var(--text); }
  .tag-desc { color: var(--dim); font-size: 13.5px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; font-size: 13.5px; }
  th, td { text-align: left; vertical-align: top; padding: 7px 10px; border-bottom: 1px solid var(--line); }
  th { color: var(--dim); font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; }
  .status { font-weight: 700; font-family: ui-monospace, monospace; white-space: nowrap; }
  .s2 { color: var(--ok); }
  .s4 { color: var(--warn); }
  .s5 { color: var(--danger); }
  .media { margin-top: 4px; }
  .schema-summary { color: var(--dim); font-size: 13px; }
  details { border-top: 1px dashed var(--line); padding-top: 8px; margin-top: 8px; }
  details:first-of-type { border-top: 0; padding-top: 0; }
  details summary { cursor: pointer; font-size: 13px; }
  details.schema, details.example { background: transparent; }
  .note {
    border-left: 3px solid var(--accent);
    background: rgba(201, 138, 75, 0.08);
    padding: 10px 14px;
    border-radius: 0 8px 8px 0;
    margin: 14px 0;
    font-size: 13.5px;
  }
  ul { margin: 8px 0; padding-left: 22px; }
  li { margin: 3px 0; }
</style>
</head>
<body>
<div class="wrap">
  <h1>${esc(doc.info.title)}</h1>
  <p class="meta">
    OpenAPI <strong>${esc(doc.openapi)}</strong> · versi dokumen <strong>${esc(doc.info.version)}</strong>
    · ${endpoints} endpoint
  </p>
  <div class="note">
    Dokumen ini hanya aktif di mode non-produksi (<code>NODE_ENV != production</code>).
    Spesifikasi mentah tersedia di <a href="docs.json">/api/docs.json</a>.
  </div>
  <p>${richText(doc.info.description ?? '')}</p>
  ${servers ? `<h4>Server</h4><ul>${servers}</ul>` : ''}
  <ul class="toc">
    ${(doc.tags ?? []).map((tag) => `<li><a href="#tag-${esc(tag.name)}">${esc(tag.name)}</a></li>`).join('')}
    <li><a href="#schemas">Skema</a></li>
  </ul>
  ${renderOperations(doc)}
  ${renderSchemas(doc)}
</div>
</body>
</html>`;
}

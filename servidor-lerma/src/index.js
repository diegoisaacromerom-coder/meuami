/* Servidor del micrositio de Lerma · meuami.org/lerma/
 *
 * Corre en Cloudflare Workers sobre una base D1 (datos) y Workers KV o R2
 * (archivos). Es independiente de los servidores de Iztapalapa: otra base,
 * otro almacén y otras cuentas.
 *
 * Todas las reglas viven aquí. El panel solo muestra lo que este servidor le
 * entrega; quien lo modifique en su navegador no obtiene nada que sus permisos
 * no le den.
 *
 * Cuentas: usuario (no correo, no nombre), contraseña y, si la persona la
 * activa, código de 6 dígitos de una app de autenticación. Nadie se registra
 * solo: se entra por un enlace de invitación de la administración.
 *
 * Permisos por sección. La administración crea secciones públicas o internas y
 * da a cada cuenta, en cada sección, cuatro permisos:
 *   ver     leer la sección (las públicas las ve cualquiera, incluso sin cuenta)
 *   subir   crear entradas y adjuntarles archivos; editar y borrar las propias
 *   editar  editar entradas de otras personas
 *   borrar  borrar entradas y archivos de otras personas
 * Lo que se sube en una sección pública se publica de inmediato en el sitio.
 */

const ESQUEMA = [
  "CREATE TABLE IF NOT EXISTS personas ( id TEXT PRIMARY KEY, usuario TEXT NOT NULL UNIQUE, alias TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, sal TEXT NOT NULL, verificador TEXT NOT NULL, totp TEXT NOT NULL DEFAULT '', activa INTEGER NOT NULL DEFAULT 1, creada TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS fichas ( ficha TEXT PRIMARY KEY, persona TEXT NOT NULL, creada TEXT NOT NULL, expira TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_fichas_expira ON fichas (expira)",
  "CREATE TABLE IF NOT EXISTS invitaciones ( clave TEXT PRIMARY KEY, tipo TEXT NOT NULL CHECK (tipo IN ('alta','restablecer')), admin INTEGER NOT NULL DEFAULT 0, permisos TEXT NOT NULL DEFAULT '{}', persona TEXT NOT NULL DEFAULT '', creada_por TEXT NOT NULL DEFAULT '', creada TEXT NOT NULL, expira TEXT NOT NULL, usada INTEGER NOT NULL DEFAULT 0 )",
  "CREATE TABLE IF NOT EXISTS intentos ( quien TEXT PRIMARY KEY, cuantos INTEGER NOT NULL DEFAULT 0, hasta TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS secciones ( id TEXT PRIMARY KEY, nombre TEXT NOT NULL, descripcion TEXT NOT NULL DEFAULT '', visibilidad TEXT NOT NULL DEFAULT 'interna' CHECK (visibilidad IN ('publica','interna')), tipos TEXT NOT NULL DEFAULT '[]', orden INTEGER NOT NULL DEFAULT 0, creada TEXT NOT NULL, creada_por TEXT NOT NULL DEFAULT '' )",
  "CREATE TABLE IF NOT EXISTS permisos ( persona TEXT NOT NULL, seccion TEXT NOT NULL, ver INTEGER NOT NULL DEFAULT 0, subir INTEGER NOT NULL DEFAULT 0, editar INTEGER NOT NULL DEFAULT 0, borrar INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (persona, seccion) )",
  "CREATE TABLE IF NOT EXISTS entradas ( id TEXT PRIMARY KEY, seccion TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT '', titulo TEXT NOT NULL, fecha TEXT NOT NULL, de TEXT NOT NULL DEFAULT '', texto TEXT NOT NULL DEFAULT '', visible INTEGER NOT NULL DEFAULT 1, autor TEXT NOT NULL, creada TEXT NOT NULL, actualizada TEXT NOT NULL, actualizada_por TEXT NOT NULL DEFAULT '' )",
  "CREATE INDEX IF NOT EXISTS idx_entradas_seccion ON entradas (seccion, fecha)",
  "CREATE TABLE IF NOT EXISTS archivos ( id TEXT PRIMARY KEY, entrada TEXT NOT NULL, nombre TEXT NOT NULL, llave TEXT NOT NULL, mime TEXT NOT NULL, tamano INTEGER NOT NULL DEFAULT 0, subido_por TEXT NOT NULL, creado TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_archivos_entrada ON archivos (entrada)",
  "CREATE TABLE IF NOT EXISTS historial ( id INTEGER PRIMARY KEY AUTOINCREMENT, accion TEXT NOT NULL, detalle TEXT NOT NULL DEFAULT '', autor TEXT NOT NULL, creado TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS ajustes ( clave TEXT PRIMARY KEY, valor TEXT NOT NULL DEFAULT '' )",
  "CREATE TABLE IF NOT EXISTS diapositivas ( id TEXT PRIMARY KEY, tipo TEXT NOT NULL DEFAULT 'logo' CHECK (tipo IN ('logo','foto')), orden INTEGER NOT NULL DEFAULT 0, activa INTEGER NOT NULL DEFAULT 1, imagen TEXT NOT NULL DEFAULT '', llave TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT '', alt TEXT NOT NULL DEFAULT '', titulo TEXT NOT NULL DEFAULT '', texto TEXT NOT NULL DEFAULT '', etiqueta TEXT NOT NULL DEFAULT '', enlace TEXT NOT NULL DEFAULT '', boton TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'magenta', creada TEXT NOT NULL, creada_por TEXT NOT NULL DEFAULT '' )",
];

// Columnas que se agregaron después. SQLite no tiene "ADD COLUMN IF NOT EXISTS":
// se intentan una por una y se ignora el aviso de columna repetida.
const MIGRACIONES = [
  "ALTER TABLE secciones ADD COLUMN formato TEXT NOT NULL DEFAULT 'lista'",
  "ALTER TABLE entradas ADD COLUMN fijada INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE entradas ADD COLUMN enlace TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE entradas ADD COLUMN hora TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE entradas ADD COLUMN lugar TEXT NOT NULL DEFAULT ''",
];

// Contenido inicial, una sola vez por base: si después se borra una sección, no vuelve.
const SEMILLAS = [
  [
    "INSERT OR IGNORE INTO secciones (id, nombre, descripcion, visibilidad, tipos, orden, creada) VALUES " +
    "('comunicados','Comunicados','Comunicados de asamblea, pronunciamientos y comunicados institucionales que tocan a la Unidad Lerma.','publica','[\"Comunicado de asamblea\",\"Pronunciamiento\",\"Comunicado institucional\",\"Aviso\"]',1,datetime('now'))," +
    "('documentos','Documentos','Acuerdos, oficios, pliegos y demás documentos. Se publican completos y sin modificar.','publica','[\"Minuta\",\"Oficio\",\"Acuerdo\",\"Pliego\",\"Documento\"]',2,datetime('now'))",
  ],
  [
    "UPDATE secciones SET formato = 'tarjetas' WHERE id = 'comunicados' AND formato = 'lista'",
    "INSERT OR IGNORE INTO secciones (id, nombre, descripcion, visibilidad, tipos, orden, formato, creada) VALUES " +
    "('agenda','Agenda','Asambleas, mesas de diálogo y actividades, con fecha, hora y lugar.','publica','[\"Asamblea\",\"Mesa de diálogo\",\"Actividad\"]',0,'agenda',datetime('now'))",
  ],
  [
    // «Documentos y minutas» pasa a «Documentos», solo si nadie le cambió antes el nombre o los tipos.
    "UPDATE secciones SET nombre = 'Documentos', descripcion = 'Acuerdos, oficios, pliegos y demás documentos. Se publican completos y sin modificar.' WHERE id = 'documentos' AND nombre = 'Documentos y minutas'",
    "UPDATE secciones SET tipos = '[\"Acuerdo\",\"Oficio\",\"Pliego\",\"Documento\"]' WHERE id = 'documentos' AND tipos = '[\"Minuta\",\"Oficio\",\"Acuerdo\",\"Pliego\",\"Documento\"]'",
  ],
  [
    // Se quita la sección Agenda que se sembró al principio, solo si sigue vacía.
    "DELETE FROM permisos WHERE seccion = 'agenda' AND NOT EXISTS (SELECT 1 FROM entradas WHERE seccion = 'agenda')",
    "DELETE FROM secciones WHERE id = 'agenda' AND NOT EXISTS (SELECT 1 FROM entradas WHERE seccion = 'agenda')",
  ],
];

let baseLista = false;
async function prepararBase(env) {
  if (baseLista) return;
  await env.DB.batch(ESQUEMA.map((q) => env.DB.prepare(q)));
  for (const q of MIGRACIONES) {
    try { await env.DB.prepare(q).run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  const v = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'semilla'").first();
  for (let i = Number(v ? v.valor : 0); i < SEMILLAS.length; i++) {
    await env.DB.batch([...SEMILLAS[i].map((q) => env.DB.prepare(q)),
      env.DB.prepare("INSERT INTO ajustes (clave, valor) VALUES ('semilla', ?1) ON CONFLICT(clave) DO UPDATE SET valor = ?1").bind(String(i + 1))]);
  }
  baseLista = true;
}

/* ---------- Valores permitidos ---------- */

const PERMISOS = ["ver", "subir", "editar", "borrar"];
const FORMATOS = ["tarjetas", "lista", "agenda"];
const COLORES = ["magenta", "azul", "morado", "verde", "naranja", "rojo"];
const TIPO_DIAPO = ["logo", "foto"];
const IMAGEN = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const VISIBILIDAD = ["publica", "interna"];
const MIME = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword", xls: "application/vnd.ms-excel", odt: "application/vnd.oasis.opendocument.text",
  txt: "text/plain", csv: "text/csv", zip: "application/zip",
  mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "video/mp4",
};
// Tipos que el navegador puede mostrar sin riesgo dentro de la página pública.
const EN_LINEA = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "audio/mpeg", "audio/mp4", "video/mp4"];
const TOPE_ARCHIVO = 50 * 1024 * 1024;
const VIDA_SESION = 12 * 60 * 60 * 1000;
const VIDA_INVITACION = 72 * 60 * 60 * 1000;
const VIDA_ENLACE = 5 * 60 * 1000;
const VUELTAS = 310000;
const TOPE_INTENTOS = 8;
const CASTIGO = 15 * 60 * 1000;

/* ---------- Almacén de archivos ----------
   Usa R2 si está enlazado (10 GB gratis, pide activar la suscripción de R2 con
   un método de pago) o, si no, Workers KV (1 GB gratis, sin tarjeta, máximo
   25 MB por archivo). Para pasar de KV a R2 basta con enlazar R2: los archivos
   nuevos irán ahí y los viejos se siguen leyendo de KV. */

const TOPE_KV = 25 * 1024 * 1024;
const almacen = (env) => env.ARCHIVOS ? "r2" : env.ARCHIVOS_KV ? "kv" : null;
const topeArchivo = (env) => (almacen(env) === "kv" ? TOPE_KV : TOPE_ARCHIVO);
async function guardarObjeto(env, llave, datos, mime) {
  if (env.ARCHIVOS) return env.ARCHIVOS.put(llave, datos, { httpMetadata: { contentType: mime } });
  return env.ARCHIVOS_KV.put(llave, datos);
}
async function leerObjeto(env, llave) {
  if (env.ARCHIVOS) { const o = await env.ARCHIVOS.get(llave); if (o) return o.body; }
  if (env.ARCHIVOS_KV) return env.ARCHIVOS_KV.get(llave, { type: "stream" });
  return null;
}
async function borrarObjeto(env, llave) {
  if (env.ARCHIVOS) await env.ARCHIVOS.delete(llave);
  if (env.ARCHIVOS_KV) await env.ARCHIVOS_KV.delete(llave);
}

/* ---------- Utilidades ---------- */

const ORIGENES = ["https://meuami.org", "https://www.meuami.org"];

function origenPermitido(pet, env) {
  const o = pet.headers.get("Origin");
  if (!o) return null;
  if (ORIGENES.includes(o)) return o;
  if (env.ORIGEN_EXTRA && env.ORIGEN_EXTRA.split(",").map((x) => x.trim()).includes(o)) return o;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return o;
  return null;
}

function cabeceras(pet, env, extra) {
  const h = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra };
  const o = origenPermitido(pet, env);
  if (o) { h["Access-Control-Allow-Origin"] = o; h["Vary"] = "Origin"; }
  return h;
}

class Falla extends Error { constructor(estado, mensaje) { super(mensaje); this.estado = estado; } }
const falla = (estado, mensaje) => { throw new Falla(estado, mensaje); };

const texto = (v, tope) => String(v == null ? "" : v).trim().slice(0, tope || 200);
const ahora = () => new Date().toISOString();
const cod = new TextEncoder();
const aHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const alAzarHex = (n) => aHex(crypto.getRandomValues(new Uint8Array(n)));
const nuevoId = () => crypto.randomUUID();
const sha256Hex = async (t) => aHex(await crypto.subtle.digest("SHA-256", cod.encode(t)));

function mismaClave(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = cod.encode(a), y = cod.encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function hmacHex(secreto, mensaje) {
  const llave = await crypto.subtle.importKey("raw", cod.encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return aHex(await crypto.subtle.sign("HMAC", llave, cod.encode(mensaje)));
}

function secreto(env) {
  if (!env.SECRETO || env.SECRETO.length < 20) falla(503, "El servidor no tiene configurado su SECRETO (mínimo 20 caracteres).");
  return env.SECRETO;
}

async function cuerpo(pet) {
  try { return (await pet.json()) || {}; } catch (e) { falla(400, "Cuerpo inválido."); }
}

const elegir = (v, lista, campo) => { if (!lista.includes(v)) falla(400, `Valor no válido para ${campo}.`); return v; };
const fecha = (v) => { const t = texto(v, 10); if (!t) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) falla(400, "Fecha no válida."); return t; };

/* ---------- Contraseñas y segundo factor ----------

   Igual que en el servidor del eje 2: el estirado (PBKDF2, 310 000 vueltas)
   ocurre en el navegador, porque un Worker gratuito tiene unos 10 ms de CPU por
   petición. Aquí se guarda SHA-256 del valor derivado con una pimienta que solo
   conoce el servidor. La sal de cada persona es pública; a un usuario que no
   existe se le da una sal falsa estable para no delatar quién tiene cuenta. */

const salFingida = async (usuario, env) => (await hmacHex(secreto(env), "sal-fingida:" + usuario)).slice(0, 32);
const verificadorDe = async (derivada, sal, env) => hmacHex(secreto(env), "verificador:" + derivada + ":" + sal);

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32aBytes(s) {
  const limpio = String(s).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, valor = 0; const salida = [];
  for (const c of limpio) {
    valor = (valor << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { salida.push((valor >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return new Uint8Array(salida);
}
function bytesABase32(u) {
  let bits = 0, valor = 0, salida = "";
  for (const b of u) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { salida += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) salida += B32[(valor << (5 - bits)) & 31];
  return salida;
}
async function codigoTOTP(sec, paso) {
  const llave = await crypto.subtle.importKey("raw", base32aBytes(sec), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const buf = new ArrayBuffer(8); const v = new DataView(buf);
  v.setUint32(0, Math.floor(paso / 0x100000000)); v.setUint32(4, paso >>> 0);
  const f = new Uint8Array(await crypto.subtle.sign("HMAC", llave, buf));
  const d = f[f.length - 1] & 0x0f;
  const n = ((f[d] & 0x7f) << 24) | (f[d + 1] << 16) | (f[d + 2] << 8) | f[d + 3];
  return String(n % 1000000).padStart(6, "0");
}
async function totpValido(sec, codigo) {
  const limpio = String(codigo || "").replace(/\D/g, "");
  if (limpio.length !== 6) return false;
  const paso = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) if (mismaClave(limpio, await codigoTOTP(sec, paso + d))) return true;
  return false;
}
const uriTotp = (usuario, sec) =>
  "otpauth://totp/" + encodeURIComponent("Lerma:" + usuario) + "?secret=" + sec +
  "&issuer=" + encodeURIComponent("meuami.org · Lerma") + "&digits=6&period=30";

async function frenado(env, quien) {
  const f = await env.DB.prepare("SELECT cuantos, hasta FROM intentos WHERE quien = ?1").bind(quien).first();
  if (!f) return false;
  if (new Date(f.hasta) > new Date()) return f.cuantos >= TOPE_INTENTOS;
  await env.DB.prepare("DELETE FROM intentos WHERE quien = ?1").bind(quien).run();
  return false;
}
async function apuntarFallo(env, quien) {
  await env.DB.prepare("INSERT INTO intentos (quien, cuantos, hasta) VALUES (?1, 1, ?2) ON CONFLICT(quien) DO UPDATE SET cuantos = cuantos + 1, hasta = ?2")
    .bind(quien, new Date(Date.now() + CASTIGO).toISOString()).run();
}

/* ---------- Sesión ---------- */

async function abrirSesion(env, personaId) {
  const ficha = alAzarHex(32);
  const expira = new Date(Date.now() + VIDA_SESION).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO fichas (ficha, persona, creada, expira) VALUES (?1,?2,?3,?4)").bind(await sha256Hex(ficha), personaId, ahora(), expira),
    env.DB.prepare("DELETE FROM fichas WHERE expira < ?1").bind(ahora()),
  ]);
  return { ficha, expira };
}

async function quienEs(pet, env) {
  const trae = pet.headers.get("X-Sesion") || "";
  if (!/^[0-9a-f]{64}$/.test(trae)) return null;
  const f = await env.DB.prepare(
    "SELECT p.id, p.usuario, p.alias, p.admin, p.totp <> '' AS con_codigo, f.expira FROM fichas f JOIN personas p ON p.id = f.persona WHERE f.ficha = ?1 AND p.activa = 1"
  ).bind(await sha256Hex(trae)).first();
  if (!f || new Date(f.expira) <= new Date()) return null;
  return f;
}


/* ---------- Permisos ---------- */

const esAdmin = (yo) => yo.admin === 1 || yo.admin === true;
const exigirAdmin = (yo) => { if (!esAdmin(yo)) falla(403, "Solo la administración puede hacer esto."); };

async function seccionDe(env, id) {
  const s = await env.DB.prepare("SELECT * FROM secciones WHERE id = ?1").bind(texto(id, 40)).first();
  if (!s) falla(404, "Esa sección no existe.");
  return s;
}

// Permisos de una persona en una sección. La administración los tiene todos.
async function permisosEn(env, yo, seccion) {
  if (esAdmin(yo)) return { ver: true, subir: true, editar: true, borrar: true };
  const p = await env.DB.prepare("SELECT ver, subir, editar, borrar FROM permisos WHERE persona = ?1 AND seccion = ?2").bind(yo.id, seccion.id).first() || {};
  // Subir, editar o borrar implica poder ver. Las públicas las ve cualquiera.
  const algo = !!(p.subir || p.editar || p.borrar);
  return { ver: seccion.visibilidad === "publica" || !!p.ver || algo, subir: !!p.subir, editar: !!p.editar, borrar: !!p.borrar };
}
async function exigir(env, yo, seccion, permiso, mensaje) {
  const p = await permisosEn(env, yo, seccion);
  if (!p[permiso]) falla(403, mensaje || "No tienes permiso para esto en esta sección.");
  return p;
}

async function anotar(env, autor, accion, detalle) {
  await env.DB.prepare("INSERT INTO historial (accion, detalle, autor, creado) VALUES (?1,?2,?3,?4)").bind(accion, texto(detalle, 400), autor, ahora()).run();
}

function limpiarPermisos(obj) {
  // { seccion: {ver, subir, editar, borrar} } con claves válidas y valores 0/1.
  const out = {};
  if (!obj || typeof obj !== "object") return out;
  for (const [sec, p] of Object.entries(obj).slice(0, 100)) {
    if (!/^[a-z0-9-]{1,40}$/.test(sec) || !p || typeof p !== "object") continue;
    out[sec] = {}; for (const k of PERMISOS) out[sec][k] = p[k] ? 1 : 0;
  }
  return out;
}
async function guardarPermisos(env, persona, permisos) {
  const secs = new Set((await env.DB.prepare("SELECT id FROM secciones").all()).results.map((s) => s.id));
  const o = [];
  for (const [sec, p] of Object.entries(permisos)) {
    if (!secs.has(sec)) continue;
    if (PERMISOS.some((k) => p[k])) o.push(env.DB.prepare("INSERT INTO permisos (persona, seccion, ver, subir, editar, borrar) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(persona, seccion) DO UPDATE SET ver = ?3, subir = ?4, editar = ?5, borrar = ?6").bind(persona, sec, p.ver, p.subir, p.editar, p.borrar));
    else o.push(env.DB.prepare("DELETE FROM permisos WHERE persona = ?1 AND seccion = ?2").bind(persona, sec));
  }
  if (o.length) await env.DB.batch(o);
}

/* ---------- Rutas abiertas: instalación, invitaciones e ingreso ---------- */

async function estado(pet, env) {
  const f = await env.DB.prepare("SELECT COUNT(*) AS n FROM personas WHERE activa = 1").first();
  return { ok: true, instalado: f.n > 0, archivos: almacen(env), tope_mb: Math.round(topeArchivo(env) / 1048576), secreto: !!(env.SECRETO && env.SECRETO.length >= 20) };
}

async function instalar(pet, env) {
  const c = await cuerpo(pet);
  if (!env.CLAVE_INSTALACION) falla(503, "Falta configurar CLAVE_INSTALACION en el servidor.");
  const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  if (await frenado(env, "instalacion")) falla(429, "Demasiados intentos. Espera 15 minutos.");
  if (!mismaClave(norm(c.clave), norm(env.CLAVE_INSTALACION))) { await apuntarFallo(env, "instalacion"); falla(401, "Clave de instalación incorrecta."); }
  const f = await env.DB.prepare("SELECT COUNT(*) AS n FROM personas WHERE activa = 1").first();
  if (f.n > 0) falla(409, "El sitio ya está instalado. Pide una invitación a la administración.");
  const t = alAzarHex(24);
  await env.DB.prepare("INSERT INTO invitaciones (clave, tipo, admin, creada, expira) VALUES (?1,'alta',1,?2,?3)")
    .bind(await sha256Hex(t), ahora(), new Date(Date.now() + 3600000).toISOString()).run();
  return { ok: true, invitacion: t };
}

async function leerInvitacion(env, t) {
  if (!/^[0-9a-f]{48}$/.test(t || "")) falla(400, "El enlace no es válido.");
  const inv = await env.DB.prepare("SELECT * FROM invitaciones WHERE clave = ?1").bind(await sha256Hex(t)).first();
  if (!inv || inv.usada || new Date(inv.expira) <= new Date()) falla(410, "Este enlace ya se usó o caducó. Pide uno nuevo a la administración.");
  return inv;
}

async function verInvitacion(pet, env) {
  const inv = await leerInvitacion(env, new URL(pet.url).searchParams.get("t"));
  let usuario = "";
  if (inv.tipo === "restablecer") {
    const p = await env.DB.prepare("SELECT usuario FROM personas WHERE id = ?1").bind(inv.persona).first();
    usuario = p ? p.usuario : "";
  }
  return { ok: true, tipo: inv.tipo, admin: !!inv.admin, usuario };
}

async function aceptar(pet, env) {
  const c = await cuerpo(pet);
  const inv = await leerInvitacion(env, c.t);
  const sal = texto(c.sal, 64), derivada = texto(c.derivada, 200);
  if (!/^[0-9a-f]{32}$/.test(sal) || !/^[0-9a-f]{64}$/.test(derivada)) falla(400, "Faltan datos de la contraseña.");
  const verificador = await verificadorDe(derivada, sal, env);
  const claveInv = await sha256Hex(c.t);
  let personaId;
  if (inv.tipo === "alta") {
    const usuario = texto(c.usuario, 40).toLowerCase();
    const alias = texto(c.alias, 40);
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) falla(400, "El usuario admite de 3 a 40 letras minúsculas, números, punto o guion.");
    if (!alias) falla(400, "Falta el alias.");
    personaId = nuevoId();
    try {
      await env.DB.prepare("INSERT INTO personas (id, usuario, alias, admin, sal, verificador, activa, creada) VALUES (?1,?2,?3,?4,?5,?6,1,?7)")
        .bind(personaId, usuario, alias, inv.admin ? 1 : 0, sal, verificador, ahora()).run();
    } catch (e) { falla(409, "Ese usuario ya existe. Elige otro."); }
    await env.DB.prepare("UPDATE invitaciones SET usada = 1 WHERE clave = ?1").bind(claveInv).run();
    let permisos = {}; try { permisos = limpiarPermisos(JSON.parse(inv.permisos)); } catch (e) { /* sin permisos */ }
    await guardarPermisos(env, personaId, permisos);
    await anotar(env, personaId, "cuenta creada", usuario + (inv.admin ? " (administración)" : ""));
  } else {
    if (!(await env.DB.prepare("SELECT id FROM personas WHERE id = ?1").bind(inv.persona).first())) falla(410, "La cuenta ya no existe.");
    personaId = inv.persona;
    await env.DB.batch([
      env.DB.prepare("UPDATE personas SET sal = ?2, verificador = ?3, totp = '', activa = 1 WHERE id = ?1").bind(personaId, sal, verificador),
      env.DB.prepare("DELETE FROM fichas WHERE persona = ?1").bind(personaId),
      env.DB.prepare("UPDATE invitaciones SET usada = 1 WHERE clave = ?1").bind(claveInv),
    ]);
    await anotar(env, personaId, "contraseña restablecida", "");
  }
  return { ok: true, ...(await abrirSesion(env, personaId)) };
}

async function pedirSal(pet, env) {
  const c = await cuerpo(pet);
  const usuario = texto(c.usuario, 40).toLowerCase();
  if (!usuario) falla(400, "Falta el usuario.");
  const f = await env.DB.prepare("SELECT sal FROM personas WHERE usuario = ?1 AND activa = 1").bind(usuario).first();
  return { sal: f ? f.sal : await salFingida(usuario, env), vueltas: VUELTAS };
}

async function ingresar(pet, env) {
  const c = await cuerpo(pet);
  const usuario = texto(c.usuario, 40).toLowerCase();
  const derivada = texto(c.derivada, 200);
  if (!usuario || !derivada) falla(400, "Faltan datos.");
  if (await frenado(env, usuario)) falla(429, "Demasiados intentos fallidos. Espera 15 minutos.");
  const f = await env.DB.prepare("SELECT id, sal, verificador, totp FROM personas WHERE usuario = ?1 AND activa = 1").bind(usuario).first();
  const dado = await verificadorDe(derivada, f ? f.sal : await salFingida(usuario, env), env);
  const esperado = f ? f.verificador : await sha256Hex("nadie:" + usuario);
  if (!f || !mismaClave(dado, esperado)) { await apuntarFallo(env, usuario); falla(401, "Usuario o contraseña incorrectos."); }
  if (f.totp) {
    if (!String(c.codigo || "").trim()) return { ok: false, requiere_codigo: true };
    if (!(await totpValido(f.totp, c.codigo))) { await apuntarFallo(env, usuario); falla(401, "El código no coincide."); }
  }
  await env.DB.prepare("DELETE FROM intentos WHERE quien = ?1").bind(usuario).run();
  return { ok: true, ...(await abrirSesion(env, f.id)) };
}

async function salir(pet, env) {
  const trae = pet.headers.get("X-Sesion") || "";
  if (/^[0-9a-f]{64}$/.test(trae)) await env.DB.prepare("DELETE FROM fichas WHERE ficha = ?1").bind(await sha256Hex(trae)).run();
  return { ok: true };
}

/* ---------- Lo público: lo que lee meuami.org/lerma sin cuenta ---------- */

async function publico(pet, env) {
  const secs = (await env.DB.prepare("SELECT id, nombre, descripcion, tipos, formato FROM secciones WHERE visibilidad = 'publica' ORDER BY orden, nombre").all()).results;
  const ents = (await env.DB.prepare("SELECT e.id, e.seccion, e.tipo, e.titulo, e.fecha, e.hora, e.lugar, e.de, e.texto, e.enlace, e.fijada FROM entradas e JOIN secciones s ON s.id = e.seccion WHERE s.visibilidad = 'publica' AND e.visible = 1 ORDER BY e.fijada DESC, e.fecha DESC, e.hora DESC, e.creada DESC LIMIT 2000").all()).results;
  const arch = (await env.DB.prepare("SELECT a.id, a.entrada, a.nombre, a.mime, a.tamano FROM archivos a JOIN entradas e ON e.id = a.entrada JOIN secciones s ON s.id = e.seccion WHERE s.visibilidad = 'publica' AND e.visible = 1 ORDER BY a.creado").all()).results;
  const porEntrada = {};
  for (const a of arch) (porEntrada[a.entrada] ||= []).push({ id: a.id, nombre: a.nombre, mime: a.mime, tamano: a.tamano });
  return {
    aviso: await avisoVigente(env),
    carrusel: await diapositivasPublicas(env),
    secciones: secs.map((s) => ({ id: s.id, nombre: s.nombre, descripcion: s.descripcion, formato: s.formato, tipos: JSON.parse(s.tipos || "[]"),
      entradas: ents.filter((e) => e.seccion === s.id).map((e) => ({ ...e, fijada: !!e.fijada, archivos: porEntrada[e.id] || [] })) })),
    generado: ahora(),
  };
}

// Archivo de una entrada visible en una sección pública. Sin sesión.
async function archivoPublico(pet, env, id) {
  const a = await env.DB.prepare("SELECT a.nombre, a.llave, a.mime FROM archivos a JOIN entradas e ON e.id = a.entrada JOIN secciones s ON s.id = e.seccion WHERE a.id = ?1 AND s.visibilidad = 'publica' AND e.visible = 1").bind(id).first();
  if (!a) falla(404, "Ese archivo no existe o no es público.");
  const datos = await leerObjeto(env, a.llave);
  if (!datos) falla(404, "Ese archivo no existe.");
  const enLinea = EN_LINEA.includes(a.mime);
  return new Response(datos, { headers: {
    "Content-Type": a.mime,
    "Content-Disposition": (enLinea ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(a.nombre),
    "Cache-Control": "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": "*",
  } });
}

// Descarga de un archivo interno con enlace firmado (caduca en 5 minutos).
async function descargar(pet, env, id) {
  const u = new URL(pet.url);
  const e = u.searchParams.get("e") || "", f = u.searchParams.get("f") || "";
  if (!/^\d+$/.test(e) || Number(e) < Date.now()) falla(410, "El enlace caducó. Vuelve a pedirlo desde el panel.");
  if (!mismaClave(f, await hmacHex(secreto(env), "descarga:" + id + ":" + e))) falla(403, "Enlace no válido.");
  const a = await env.DB.prepare("SELECT nombre, llave, mime FROM archivos WHERE id = ?1").bind(id).first();
  if (!a) falla(404, "No existe ese archivo.");
  const datos = await leerObjeto(env, a.llave);
  if (!datos) falla(404, "No existe ese archivo.");
  return new Response(datos, { headers: {
    "Content-Type": a.mime,
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(a.nombre),
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  } });
}

/* ---------- Con sesión: mi cuenta ---------- */

async function yo(pet, env, quien) {
  const secs = (await env.DB.prepare("SELECT * FROM secciones ORDER BY orden, nombre").all()).results;
  const permisos = {};
  for (const s of secs) { const p = await permisosEn(env, quien, s); if (p.ver) permisos[s.id] = p; }
  return { id: quien.id, usuario: quien.usuario, alias: quien.alias, admin: esAdmin(quien), con_codigo: !!quien.con_codigo, permisos };
}

async function cambiarClave(pet, env, quien) {
  const c = await cuerpo(pet);
  const p = await env.DB.prepare("SELECT sal, verificador, totp FROM personas WHERE id = ?1").bind(quien.id).first();
  if (await frenado(env, quien.usuario)) falla(429, "Demasiados intentos fallidos. Espera 15 minutos.");
  const ok = mismaClave(await verificadorDe(texto(c.derivada_actual, 200), p.sal, env), p.verificador) && (!p.totp || (await totpValido(p.totp, c.codigo)));
  if (!ok) { await apuntarFallo(env, quien.usuario); falla(401, "Contraseña actual o código incorrectos."); }
  const sal = texto(c.sal, 64), derivada = texto(c.derivada, 200);
  if (!/^[0-9a-f]{32}$/.test(sal) || !/^[0-9a-f]{64}$/.test(derivada)) falla(400, "Faltan datos de la contraseña nueva.");
  await env.DB.batch([
    env.DB.prepare("UPDATE personas SET sal = ?2, verificador = ?3 WHERE id = ?1").bind(quien.id, sal, await verificadorDe(derivada, sal, env)),
    // Cierra las demás sesiones abiertas de la persona.
    env.DB.prepare("DELETE FROM fichas WHERE persona = ?1 AND ficha <> ?2").bind(quien.id, await sha256Hex(pet.headers.get("X-Sesion") || "")),
  ]);
  return { ok: true };
}

async function codigoActivar(pet, env, quien) {
  const c = await cuerpo(pet);
  if (!c.codigo) {
    const sec = bytesABase32(crypto.getRandomValues(new Uint8Array(20)));
    return { secreto: sec, uri: uriTotp(quien.usuario, sec) };
  }
  const sec = texto(c.secreto, 64);
  if (!/^[A-Z2-7]{32}$/.test(sec) || !(await totpValido(sec, c.codigo))) falla(401, "El código no coincide. Revisa la hora del teléfono e intenta con el siguiente.");
  await env.DB.prepare("UPDATE personas SET totp = ?2 WHERE id = ?1").bind(quien.id, sec).run();
  return { ok: true };
}

async function codigoQuitar(pet, env, quien) {
  const c = await cuerpo(pet);
  const p = await env.DB.prepare("SELECT sal, verificador FROM personas WHERE id = ?1").bind(quien.id).first();
  if (await frenado(env, quien.usuario)) falla(429, "Demasiados intentos fallidos. Espera 15 minutos.");
  if (!mismaClave(await verificadorDe(texto(c.derivada_actual, 200), p.sal, env), p.verificador)) { await apuntarFallo(env, quien.usuario); falla(401, "Contraseña incorrecta."); }
  await env.DB.prepare("UPDATE personas SET totp = '' WHERE id = ?1").bind(quien.id).run();
  return { ok: true };
}

async function inicio(pet, env, quien) {
  return { yo: await yo(pet, env, quien), secciones: await verSecciones(pet, env, quien) };
}

/* ---------- Secciones ---------- */

async function verSecciones(pet, env, quien) {
  const secs = (await env.DB.prepare("SELECT s.*, (SELECT COUNT(*) FROM entradas e WHERE e.seccion = s.id) AS n FROM secciones s ORDER BY orden, nombre").all()).results;
  const out = [];
  for (const s of secs) {
    const p = await permisosEn(env, quien, s);
    if (p.ver) out.push({ ...s, tipos: JSON.parse(s.tipos || "[]"), mis_permisos: p });
  }
  return out;
}

function datosSeccion(c, parcial) {
  const s = {};
  if (!parcial || c.nombre !== undefined) { s.nombre = texto(c.nombre, 80); if (!s.nombre) falla(400, "Falta el nombre de la sección."); }
  if (c.descripcion !== undefined) s.descripcion = texto(c.descripcion, 600);
  if (!parcial || c.visibilidad !== undefined) s.visibilidad = elegir(c.visibilidad || "interna", VISIBILIDAD, "visibilidad");
  if (c.tipos !== undefined) {
    const l = (Array.isArray(c.tipos) ? c.tipos : String(c.tipos).split(",")).map((t) => texto(t, 40)).filter(Boolean).slice(0, 20);
    s.tipos = JSON.stringify([...new Set(l)]);
  }
  if (c.orden !== undefined) s.orden = Math.max(0, Math.min(999, parseInt(c.orden, 10) || 0));
  if (!parcial || c.formato !== undefined) s.formato = elegir(c.formato || "lista", FORMATOS, "formato");
  return s;
}

async function crearSeccion(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const s = datosSeccion(c, false);
  let id = texto(c.id || s.nombre, 60).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  if (!id) falla(400, "El nombre debe tener letras o números.");
  if (await env.DB.prepare("SELECT id FROM secciones WHERE id = ?1").bind(id).first()) id = (id.slice(0, 33) + "-" + alAzarHex(3));
  const orden = s.orden ?? (((await env.DB.prepare("SELECT MAX(orden) AS m FROM secciones").first()).m || 0) + 1);
  await env.DB.prepare("INSERT INTO secciones (id, nombre, descripcion, visibilidad, tipos, orden, formato, creada, creada_por) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)")
    .bind(id, s.nombre, s.descripcion || "", s.visibilidad, s.tipos || "[]", orden, s.formato, ahora(), quien.id).run();
  await anotar(env, quien.id, "sección creada", `${s.nombre} (${s.visibilidad})`);
  return { ok: true, id };
}

async function editarSeccion(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const antes = await seccionDe(env, c.id);
  const s = datosSeccion(c, true);
  const cols = Object.keys(s); if (!cols.length) falla(400, "Nada que cambiar.");
  await env.DB.prepare(`UPDATE secciones SET ${cols.map((k) => k + " = ?").join(", ")} WHERE id = ?`).bind(...cols.map((k) => s[k]), antes.id).run();
  if (s.visibilidad && s.visibilidad !== antes.visibilidad) await anotar(env, quien.id, "sección ahora " + s.visibilidad, antes.nombre);
  else await anotar(env, quien.id, "sección editada", antes.nombre);
  return { ok: true };
}

async function borrarSeccion(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const s = await seccionDe(env, c.id);
  const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM entradas WHERE seccion = ?1").bind(s.id).first()).n;
  if (n > 0) falla(409, `La sección tiene ${n} entradas. Bórralas o muévelas antes.`);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM secciones WHERE id = ?1").bind(s.id),
    env.DB.prepare("DELETE FROM permisos WHERE seccion = ?1").bind(s.id),
  ]);
  await anotar(env, quien.id, "sección borrada", s.nombre);
  return { ok: true };
}

/* ---------- Entradas ---------- */

async function verEntradas(pet, env, quien) {
  const s = await seccionDe(env, new URL(pet.url).searchParams.get("seccion"));
  await exigir(env, quien, s, "ver", "No tienes acceso a esta sección.");
  const ents = (await env.DB.prepare("SELECT e.*, p.alias AS autor_alias FROM entradas e LEFT JOIN personas p ON p.id = e.autor WHERE e.seccion = ?1 ORDER BY e.fijada DESC, e.fecha DESC, e.hora DESC, e.creada DESC").bind(s.id).all()).results;
  const arch = (await env.DB.prepare("SELECT a.id, a.entrada, a.nombre, a.mime, a.tamano, a.creado FROM archivos a JOIN entradas e ON e.id = a.entrada WHERE e.seccion = ?1 ORDER BY a.creado").bind(s.id).all()).results;
  const por = {}; for (const a of arch) (por[a.entrada] ||= []).push(a);
  return ents.map((e) => ({ ...e, archivos: por[e.id] || [] }));
}

function datosEntrada(c, s, parcial) {
  const d = {};
  if (!parcial || c.titulo !== undefined) { d.titulo = texto(c.titulo, 200); if (!d.titulo) falla(400, "Falta el título."); }
  if (!parcial || c.fecha !== undefined) { d.fecha = fecha(c.fecha) || ahora().slice(0, 10); }
  if (c.tipo !== undefined) {
    d.tipo = texto(c.tipo, 40);
    const tipos = JSON.parse(s.tipos || "[]");
    if (d.tipo && tipos.length && !tipos.includes(d.tipo)) falla(400, "Ese tipo no existe en esta sección.");
  }
  if (c.de !== undefined) d.de = texto(c.de, 120);
  if (c.texto !== undefined) d.texto = texto(c.texto, 30000);
  if (c.visible !== undefined) d.visible = c.visible ? 1 : 0;
  if (c.fijada !== undefined) d.fijada = c.fijada ? 1 : 0;
  if (c.enlace !== undefined) d.enlace = enlaceSeguro(c.enlace);
  if (c.lugar !== undefined) d.lugar = texto(c.lugar, 160);
  if (c.hora !== undefined) {
    d.hora = texto(c.hora, 5);
    if (d.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora)) falla(400, "La hora va como HH:MM, por ejemplo 16:30.");
  }
  return d;
}

async function crearEntrada(pet, env, quien) {
  const c = await cuerpo(pet);
  const s = await seccionDe(env, c.seccion);
  await exigir(env, quien, s, "subir", "No tienes permiso para subir en esta sección.");
  const d = datosEntrada(c, s, false);
  const id = nuevoId(), t = ahora();
  await env.DB.prepare("INSERT INTO entradas (id, seccion, tipo, titulo, fecha, de, texto, visible, autor, creada, actualizada, actualizada_por, fijada, enlace, hora, lugar) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10,?9,?11,?12,?13,?14)")
    .bind(id, s.id, d.tipo || "", d.titulo, d.fecha, d.de || "", d.texto || "", d.visible ?? 1, quien.id, t, d.fijada || 0, d.enlace || "", d.hora || "", d.lugar || "").run();
  await anotar(env, quien.id, "entrada creada", `${s.nombre}: ${d.titulo}`);
  return { ok: true, id };
}

async function entradaConPermiso(env, quien, id, accion) {
  const e = await env.DB.prepare("SELECT * FROM entradas WHERE id = ?1").bind(texto(id, 64)).first();
  if (!e) falla(404, "Esa entrada no existe.");
  const s = await seccionDe(env, e.seccion);
  const p = await permisosEn(env, quien, s);
  const propia = e.autor === quien.id && p.subir;
  if (accion === "editar" && !(propia || p.editar)) falla(403, "Solo puedes editar tus propias entradas en esta sección.");
  if (accion === "borrar" && !(propia || p.borrar)) falla(403, "Solo puedes borrar tus propias entradas en esta sección.");
  return { e, s };
}

async function editarEntrada(pet, env, quien) {
  const c = await cuerpo(pet);
  const { e, s } = await entradaConPermiso(env, quien, c.id, "editar");
  const d = datosEntrada(c, s, true);
  const cols = Object.keys(d); if (!cols.length) falla(400, "Nada que cambiar.");
  await env.DB.prepare(`UPDATE entradas SET ${cols.map((k) => k + " = ?").join(", ")}, actualizada = ?, actualizada_por = ? WHERE id = ?`).bind(...cols.map((k) => d[k]), ahora(), quien.id, e.id).run();
  await anotar(env, quien.id, "entrada editada", `${s.nombre}: ${d.titulo || e.titulo}`);
  return { ok: true };
}

async function borrarEntrada(pet, env, quien) {
  const c = await cuerpo(pet);
  const { e, s } = await entradaConPermiso(env, quien, c.id, "borrar");
  const arch = (await env.DB.prepare("SELECT llave FROM archivos WHERE entrada = ?1").bind(e.id).all()).results;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM archivos WHERE entrada = ?1").bind(e.id),
    env.DB.prepare("DELETE FROM entradas WHERE id = ?1").bind(e.id),
  ]);
  for (const a of arch) await borrarObjeto(env, a.llave);
  await anotar(env, quien.id, "entrada borrada", `${s.nombre}: ${e.titulo}`);
  return { ok: true };
}

/* ---------- Archivos ---------- */

async function subirArchivo(pet, env, quien) {
  if (!almacen(env)) falla(501, "El servidor no tiene conectado un almacén de archivos (R2 o KV).");
  const tope = topeArchivo(env), topeMb = Math.round(tope / 1048576);
  const u = new URL(pet.url).searchParams;
  const { e, s } = await entradaConPermiso(env, quien, u.get("entrada"), "editar");
  const nombre = texto(u.get("nombre"), 160).replace(/[\\/\u0000-\u001f"]/g, "_");
  const ext = (nombre.split(".").pop() || "").toLowerCase();
  if (!nombre || !MIME[ext]) falla(415, "Tipo de archivo no admitido. Se aceptan PDF, imágenes, documentos de Office, texto, audio, video y ZIP.");
  const largo = Number(pet.headers.get("Content-Length") || 0);
  if (largo > tope) falla(413, `El archivo pasa de ${topeMb} MB.`);
  const datos = await pet.arrayBuffer();
  if (!datos.byteLength) falla(400, "El archivo llegó vacío.");
  if (datos.byteLength > tope) falla(413, `El archivo pasa de ${topeMb} MB.`);
  const id = nuevoId();
  const llave = `${s.id}/${e.id}/${id}.${ext}`;
  await guardarObjeto(env, llave, datos, MIME[ext]);
  try {
    await env.DB.prepare("INSERT INTO archivos (id, entrada, nombre, llave, mime, tamano, subido_por, creado) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)")
      .bind(id, e.id, nombre, llave, MIME[ext], datos.byteLength, quien.id, ahora()).run();
  } catch (err) { await borrarObjeto(env, llave); throw err; }
  await anotar(env, quien.id, "archivo subido", `${s.nombre}: ${nombre}`);
  return { ok: true, id, nombre, tamano: datos.byteLength };
}

async function borrarArchivo(pet, env, quien) {
  const c = await cuerpo(pet);
  const a = await env.DB.prepare("SELECT * FROM archivos WHERE id = ?1").bind(texto(c.id, 64)).first();
  if (!a) falla(404, "No existe ese archivo.");
  const { s } = await entradaConPermiso(env, quien, a.entrada, "borrar");
  await env.DB.prepare("DELETE FROM archivos WHERE id = ?1").bind(a.id).run();
  await borrarObjeto(env, a.llave);
  await anotar(env, quien.id, "archivo borrado", `${s.nombre}: ${a.nombre}`);
  return { ok: true };
}

async function enlaceArchivo(pet, env, quien) {
  const id = texto(new URL(pet.url).searchParams.get("id"), 64);
  const a = await env.DB.prepare("SELECT a.id, e.seccion FROM archivos a JOIN entradas e ON e.id = a.entrada WHERE a.id = ?1").bind(id).first();
  if (!a) falla(404, "No existe ese archivo.");
  await exigir(env, quien, await seccionDe(env, a.seccion), "ver", "No tienes acceso a esta sección.");
  const e = String(Date.now() + VIDA_ENLACE);
  return { url: `/descarga/${id}?e=${e}&f=${await hmacHex(secreto(env), "descarga:" + id + ":" + e)}` };
}

/* ---------- Cuentas y permisos (administración) ---------- */

async function verPersonas(pet, env, quien) {
  exigirAdmin(quien);
  const ps = (await env.DB.prepare("SELECT id, usuario, alias, admin, activa, totp <> '' AS con_codigo, creada FROM personas ORDER BY activa DESC, alias").all()).results;
  const perms = (await env.DB.prepare("SELECT * FROM permisos").all()).results;
  const por = {};
  for (const p of perms) (por[p.persona] ||= {})[p.seccion] = { ver: p.ver, subir: p.subir, editar: p.editar, borrar: p.borrar };
  return ps.map((p) => ({ ...p, admin: !!p.admin, activa: !!p.activa, con_codigo: !!p.con_codigo, permisos: por[p.id] || {} }));
}

async function editarPersona(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const id = texto(c.id, 64);
  const p = await env.DB.prepare("SELECT id, usuario, admin FROM personas WHERE id = ?1").bind(id).first();
  if (!p) falla(404, "No existe esa cuenta.");
  const sets = [], vals = [];
  if (c.alias !== undefined) { const a = texto(c.alias, 40); if (!a) falla(400, "El alias no puede quedar vacío."); sets.push("alias = ?"); vals.push(a); }
  if (c.admin !== undefined || c.activa !== undefined) {
    if (id === quien.id) falla(400, "No puedes quitarte la administración ni desactivarte. Pídeselo a otra persona de administración.");
    if (c.admin !== undefined) { sets.push("admin = ?"); vals.push(c.admin ? 1 : 0); }
    if (c.activa !== undefined) { sets.push("activa = ?"); vals.push(c.activa ? 1 : 0); }
  }
  const o = [];
  if (sets.length) o.push(env.DB.prepare(`UPDATE personas SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id));
  if (c.activa === false || c.activa === 0) o.push(env.DB.prepare("DELETE FROM fichas WHERE persona = ?1").bind(id));
  if (o.length) await env.DB.batch(o);
  if (c.permisos !== undefined) await guardarPermisos(env, id, limpiarPermisos(c.permisos));
  if (!o.length && c.permisos === undefined) falla(400, "Nada que cambiar.");
  const cambios = [c.admin !== undefined ? (c.admin ? "ahora administra" : "ya no administra") : "", c.activa !== undefined ? (c.activa ? "activada" : "desactivada") : "", c.permisos !== undefined ? "permisos" : ""].filter(Boolean).join(", ");
  await anotar(env, quien.id, "cuenta editada", `${p.usuario}: ${cambios || "alias"}`);
  return { ok: true };
}

async function crearInvitacion(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const tipo = elegir(c.tipo || "alta", ["alta", "restablecer"], "tipo");
  let persona = "", admin = 0, permisos = "{}";
  if (tipo === "alta") { admin = c.admin ? 1 : 0; permisos = JSON.stringify(limpiarPermisos(c.permisos)); }
  else {
    persona = texto(c.persona, 64);
    if (!(await env.DB.prepare("SELECT id FROM personas WHERE id = ?1").bind(persona).first())) falla(404, "No existe esa cuenta.");
  }
  const t = alAzarHex(24);
  const expira = new Date(Date.now() + VIDA_INVITACION).toISOString();
  await env.DB.prepare("INSERT INTO invitaciones (clave, tipo, admin, permisos, persona, creada_por, creada, expira) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)")
    .bind(await sha256Hex(t), tipo, admin, permisos, persona, quien.id, ahora(), expira).run();
  await anotar(env, quien.id, tipo === "alta" ? "invitación creada" : "enlace de restablecimiento creado", admin ? "con administración" : "");
  return { ok: true, invitacion: t, expira };
}

async function verHistorial(pet, env, quien) {
  exigirAdmin(quien);
  const { results } = await env.DB.prepare("SELECT h.accion, h.detalle, h.creado, p.alias AS autor FROM historial h LEFT JOIN personas p ON p.id = h.autor ORDER BY h.id DESC LIMIT 300").all();
  return results;
}

/* ---------- Aviso destacado de la portada (administración) ---------- */

function enlaceSeguro(v) {
  const u = texto(v, 500);
  if (!u) return "";
  if (!/^https:\/\/[^\s"'<>]+$/.test(u)) falla(400, "El enlace debe empezar con https://");
  return u;
}

async function avisoVigente(env) {
  const f = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'aviso'").first();
  if (!f || !f.valor) return null;
  let a; try { a = JSON.parse(f.valor); } catch (e) { return null; }
  if (!a.texto) return null;
  if (a.hasta && a.hasta < ahora().slice(0, 10)) return null;
  return a;
}

async function guardarAviso(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const t = texto(c.texto, 300);
  if (!t) {
    await env.DB.prepare("DELETE FROM ajustes WHERE clave = 'aviso'").run();
    await anotar(env, quien.id, "aviso quitado", "");
    return { ok: true, aviso: null };
  }
  const a = { texto: t, enlace: enlaceSeguro(c.enlace), boton: texto(c.boton, 40), tono: elegir(c.tono || "info", ["info", "urgente"], "tono"), hasta: fecha(c.hasta) || "" };
  await env.DB.prepare("INSERT INTO ajustes (clave, valor) VALUES ('aviso', ?1) ON CONFLICT(clave) DO UPDATE SET valor = ?1").bind(JSON.stringify(a)).run();
  await anotar(env, quien.id, "aviso publicado", t);
  return { ok: true, aviso: a };
}

/* ---------- Carrusel de inicio (administración) ----------
   Cada diapositiva usa una imagen subida aquí o, si no, una imagen que ya está
   en la carpeta /lerma/ del sitio (campo imagen, solo el nombre del archivo). */

const imagenDelSitio = (v) => {
  const n = texto(v, 80);
  if (n && !/^[a-z0-9][a-z0-9._-]*\.(png|jpe?g|webp)$/i.test(n)) falla(400, "La imagen del sitio debe ser un nombre de archivo de /lerma/, por ejemplo hero.jpg.");
  return n;
};

function datosDiapositiva(c, parcial) {
  const d = {};
  if (!parcial || c.tipo !== undefined) d.tipo = elegir(c.tipo || "logo", TIPO_DIAPO, "tipo");
  if (c.imagen !== undefined) d.imagen = imagenDelSitio(c.imagen);
  if (!parcial || c.alt !== undefined) { d.alt = texto(c.alt, 300); if (!d.alt) falla(400, "Describe la imagen (texto alternativo) para quien no la ve."); }
  for (const [k, n] of [["titulo", 120], ["texto", 300], ["etiqueta", 60], ["boton", 40]]) if (c[k] !== undefined) d[k] = texto(c[k], n);
  if (c.enlace !== undefined) d.enlace = enlaceSeguro(c.enlace);
  if (c.color !== undefined) d.color = elegir(c.color || "magenta", COLORES, "color");
  if (c.activa !== undefined) d.activa = c.activa ? 1 : 0;
  return d;
}

const vistaDiapo = (d) => ({ id: d.id, tipo: d.tipo, orden: d.orden, activa: !!d.activa, imagen: d.llave ? "" : d.imagen, subida: !!d.llave,
  alt: d.alt, titulo: d.titulo, texto: d.texto, etiqueta: d.etiqueta, enlace: d.enlace, boton: d.boton, color: d.color });

async function diapositivasPublicas(env) {
  const { results } = await env.DB.prepare("SELECT * FROM diapositivas WHERE activa = 1 AND (llave <> '' OR imagen <> '') ORDER BY orden, creada").all();
  return results.map((d) => { const v = vistaDiapo(d); delete v.activa; delete v.orden; return v; });
}

async function verDiapositivas(pet, env, quien) {
  exigirAdmin(quien);
  const { results } = await env.DB.prepare("SELECT * FROM diapositivas ORDER BY orden, creada").all();
  return results.map(vistaDiapo);
}

async function crearDiapositiva(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const d = datosDiapositiva(c, false);
  const n = (await env.DB.prepare("SELECT COUNT(*) AS n, MAX(orden) AS m FROM diapositivas").first());
  if (n.n >= 12) falla(409, "El carrusel admite hasta 12 diapositivas.");
  const id = nuevoId();
  await env.DB.prepare("INSERT INTO diapositivas (id, tipo, orden, activa, imagen, alt, titulo, texto, etiqueta, enlace, boton, color, creada, creada_por) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)")
    .bind(id, d.tipo, (n.m || 0) + 1, d.activa ?? 1, d.imagen || "", d.alt, d.titulo || "", d.texto || "", d.etiqueta || "", d.enlace || "", d.boton || "", d.color || "magenta", ahora(), quien.id).run();
  await anotar(env, quien.id, "diapositiva creada", d.alt);
  return { ok: true, id };
}

async function diapositivaDe(env, id) {
  const d = await env.DB.prepare("SELECT * FROM diapositivas WHERE id = ?1").bind(texto(id, 64)).first();
  if (!d) falla(404, "Esa diapositiva no existe.");
  return d;
}

async function editarDiapositiva(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const antes = await diapositivaDe(env, c.id);
  const d = datosDiapositiva(c, true);
  const cols = Object.keys(d); if (!cols.length) falla(400, "Nada que cambiar.");
  await env.DB.prepare(`UPDATE diapositivas SET ${cols.map((k) => k + " = ?").join(", ")} WHERE id = ?`).bind(...cols.map((k) => d[k]), antes.id).run();
  // Si ahora apunta a una imagen del sitio, la subida anterior ya no se usa.
  if (d.imagen && antes.llave) {
    await env.DB.prepare("UPDATE diapositivas SET llave = '', mime = '' WHERE id = ?1").bind(antes.id).run();
    await borrarObjeto(env, antes.llave);
  }
  await anotar(env, quien.id, "diapositiva editada", d.alt || antes.alt);
  return { ok: true };
}

async function borrarDiapositiva(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const d = await diapositivaDe(env, c.id);
  await env.DB.prepare("DELETE FROM diapositivas WHERE id = ?1").bind(d.id).run();
  if (d.llave) await borrarObjeto(env, d.llave);
  await anotar(env, quien.id, "diapositiva borrada", d.alt);
  return { ok: true };
}

async function ordenarDiapositivas(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const ids = Array.isArray(c.ids) ? c.ids.slice(0, 12).map((x) => texto(x, 64)) : [];
  if (!ids.length) falla(400, "Falta el orden.");
  await env.DB.batch(ids.map((id, i) => env.DB.prepare("UPDATE diapositivas SET orden = ?2 WHERE id = ?1").bind(id, i + 1)));
  return { ok: true };
}

async function subirImagenDiapositiva(pet, env, quien) {
  exigirAdmin(quien);
  if (!almacen(env)) falla(501, "El servidor no tiene conectado un almacén de archivos (R2 o KV).");
  const u = new URL(pet.url).searchParams;
  const d = await diapositivaDe(env, u.get("id"));
  const ext = (texto(u.get("nombre"), 160).split(".").pop() || "").toLowerCase();
  if (!IMAGEN[ext]) falla(415, "La imagen debe ser PNG, JPG o WEBP.");
  const tope = 8 * 1024 * 1024;
  if (Number(pet.headers.get("Content-Length") || 0) > tope) falla(413, "La imagen pasa de 8 MB.");
  const datos = await pet.arrayBuffer();
  if (!datos.byteLength) falla(400, "La imagen llegó vacía.");
  if (datos.byteLength > tope) falla(413, "La imagen pasa de 8 MB.");
  const llave = `carrusel/${d.id}/${nuevoId()}.${ext}`;
  await guardarObjeto(env, llave, datos, IMAGEN[ext]);
  await env.DB.prepare("UPDATE diapositivas SET llave = ?2, mime = ?3, imagen = '' WHERE id = ?1").bind(d.id, llave, IMAGEN[ext]).run();
  if (d.llave) await borrarObjeto(env, d.llave);
  await anotar(env, quien.id, "imagen de diapositiva subida", d.alt);
  return { ok: true };
}

async function imagenDiapositiva(pet, env, id) {
  const d = await env.DB.prepare("SELECT llave, mime FROM diapositivas WHERE id = ?1 AND llave <> ''").bind(id).first();
  if (!d) falla(404, "Esa imagen no existe.");
  const datos = await leerObjeto(env, d.llave);
  if (!datos) falla(404, "Esa imagen no existe.");
  return new Response(datos, { headers: { "Content-Type": d.mime, "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin" } });
}

/* ---------- Reparto ---------- */

const ABIERTAS = {
  "GET /api/estado": estado,
  "POST /api/instalar": instalar,
  "GET /api/invitacion": verInvitacion,
  "POST /api/invitacion/aceptar": aceptar,
  "POST /api/sal": pedirSal,
  "POST /api/ingreso": ingresar,
  "POST /api/salir": salir,
  "GET /api/publico": publico,
};

const CON_SESION = {
  "GET /api/yo": yo,
  "GET /api/inicio": inicio,
  "POST /api/aviso": guardarAviso,
  "GET /api/diapositivas": verDiapositivas,
  "POST /api/diapositivas": crearDiapositiva,
  "POST /api/diapositivas/editar": editarDiapositiva,
  "POST /api/diapositivas/borrar": borrarDiapositiva,
  "POST /api/diapositivas/orden": ordenarDiapositivas,
  "POST /api/diapositivas/imagen": subirImagenDiapositiva,
  "POST /api/clave": cambiarClave,
  "POST /api/codigo/activar": codigoActivar,
  "POST /api/codigo/quitar": codigoQuitar,
  "GET /api/secciones": verSecciones,
  "POST /api/secciones": crearSeccion,
  "POST /api/secciones/editar": editarSeccion,
  "POST /api/secciones/borrar": borrarSeccion,
  "GET /api/entradas": verEntradas,
  "POST /api/entradas": crearEntrada,
  "POST /api/entradas/editar": editarEntrada,
  "POST /api/entradas/borrar": borrarEntrada,
  "POST /api/archivos": subirArchivo,
  "POST /api/archivos/borrar": borrarArchivo,
  "GET /api/archivos/enlace": enlaceArchivo,
  "GET /api/personas": verPersonas,
  "POST /api/personas/editar": editarPersona,
  "POST /api/invitaciones": crearInvitacion,
  "GET /api/historial": verHistorial,
};

export default {
  async fetch(pet, env) {
    const u = new URL(pet.url);
    if (pet.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cabeceras(pet, env, {
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Sesion",
        "Access-Control-Max-Age": "86400",
      }) });
    }
    const clave = pet.method + " " + u.pathname;
    try {
      await prepararBase(env);
      if (pet.method === "GET" && u.pathname.startsWith("/archivo/")) {
        const id = u.pathname.slice("/archivo/".length);
        if (!/^[0-9a-f-]{36}$/.test(id)) falla(400, "Enlace no válido.");
        return await archivoPublico(pet, env, id);
      }
      if (pet.method === "GET" && u.pathname.startsWith("/imagen/")) {
        const id = u.pathname.slice("/imagen/".length);
        if (!/^[0-9a-f-]{36}$/.test(id)) falla(400, "Enlace no válido.");
        return await imagenDiapositiva(pet, env, id);
      }
      if (pet.method === "GET" && u.pathname.startsWith("/descarga/")) {
        const id = u.pathname.slice("/descarga/".length);
        if (!/^[0-9a-f-]{36}$/.test(id)) falla(400, "Enlace no válido.");
        return await descargar(pet, env, id);
      }
      let res;
      if (ABIERTAS[clave]) res = await ABIERTAS[clave](pet, env);
      else if (CON_SESION[clave]) {
        const quien = await quienEs(pet, env);
        if (!quien) falla(401, "Tu sesión terminó. Vuelve a entrar.");
        res = await CON_SESION[clave](pet, env, quien);
      } else falla(404, "Esa ruta no existe en este servidor.");
      const extra = clave === "GET /api/publico" ? { "Cache-Control": "public, max-age=30" } : undefined;
      const h = cabeceras(pet, env, extra);
      if (clave === "GET /api/publico") h["Access-Control-Allow-Origin"] = "*";
      return new Response(JSON.stringify(res), { headers: h });
    } catch (e) {
      if (e instanceof Falla) return new Response(JSON.stringify({ error: e.message }), { status: e.estado, headers: cabeceras(pet, env) });
      console.error("fallo en " + clave + ": " + (e && e.stack || e));
      return new Response(JSON.stringify({ error: "El servidor no pudo completar la operación." }), { status: 500, headers: cabeceras(pet, env) });
    }
  },
};

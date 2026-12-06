/* Servidor del micrositio de seguimiento de la mesa · Ejes 2 y 3
 * Movimiento Estudiantil UAM-I · meuami.org/seguimiento/
 *
 * Corre en Cloudflare Workers sobre una base D1 (datos) y un almacén R2
 * (archivos). Es independiente del servidor del inventario: otra base, otro
 * almacén y otras cuentas, para que un problema en uno no toque al otro.
 *
 * Todas las reglas viven aquí. La página solo muestra lo que este servidor le
 * entrega; quien la modifique en su navegador no obtiene nada que su rol no
 * permita.
 *
 * Cuentas: usuario (no correo, no nombre), contraseña y código de 6 dígitos
 * de una app de autenticación. Nadie se registra solo: se entra por un enlace
 * de invitación que genera la administración.
 */

const ESQUEMA = [
  "CREATE TABLE IF NOT EXISTS personas ( id TEXT PRIMARY KEY, usuario TEXT NOT NULL UNIQUE, alias TEXT NOT NULL, rol TEXT NOT NULL DEFAULT 'lector' CHECK (rol IN ('admin','editor','lector')), sal TEXT NOT NULL, verificador TEXT NOT NULL, totp TEXT NOT NULL, activa INTEGER NOT NULL DEFAULT 0, invitacion TEXT NOT NULL DEFAULT '', creada TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS fichas ( ficha TEXT PRIMARY KEY, persona TEXT NOT NULL, creada TEXT NOT NULL, expira TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_fichas_expira ON fichas (expira)",
  "CREATE TABLE IF NOT EXISTS invitaciones ( clave TEXT PRIMARY KEY, tipo TEXT NOT NULL CHECK (tipo IN ('alta','restablecer')), rol TEXT NOT NULL DEFAULT 'lector', persona TEXT NOT NULL DEFAULT '', creada_por TEXT NOT NULL DEFAULT '', pendiente TEXT NOT NULL DEFAULT '', creada TEXT NOT NULL, expira TEXT NOT NULL, usada INTEGER NOT NULL DEFAULT 0 )",
  "CREATE TABLE IF NOT EXISTS intentos ( quien TEXT PRIMARY KEY, cuantos INTEGER NOT NULL DEFAULT 0, hasta TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS puntos ( id TEXT PRIMARY KEY, eje INTEGER NOT NULL, orden INTEGER NOT NULL, titulo TEXT NOT NULL, responsable TEXT NOT NULL DEFAULT '', clasificacion TEXT NOT NULL DEFAULT 'sin_clasificar', estado TEXT NOT NULL DEFAULT 'por_tratar', resumen TEXT NOT NULL DEFAULT '', proxima_accion TEXT NOT NULL DEFAULT '', actualizado TEXT NOT NULL, actualizado_por TEXT NOT NULL DEFAULT '' )",
  "CREATE TABLE IF NOT EXISTS compromisos ( id TEXT PRIMARY KEY, punto_id TEXT NOT NULL, descripcion TEXT NOT NULL, responsable_institucional TEXT NOT NULL DEFAULT '', fecha_limite TEXT, evidencia_requerida TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'pendiente', evidencia_archivo TEXT, creado_por TEXT NOT NULL, creado TEXT NOT NULL, actualizado TEXT NOT NULL, CHECK (estado <> 'cumplido' OR evidencia_archivo IS NOT NULL) )",
  "CREATE INDEX IF NOT EXISTS idx_compromisos_punto ON compromisos (punto_id)",
  "CREATE TABLE IF NOT EXISTS archivos ( id TEXT PRIMARY KEY, punto_id TEXT, eje INTEGER NOT NULL, nombre TEXT NOT NULL, llave TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'otro', uso TEXT NOT NULL DEFAULT 'interno', tamano INTEGER NOT NULL DEFAULT 0, mime TEXT NOT NULL DEFAULT 'application/octet-stream', subido_por TEXT NOT NULL, creado TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_archivos_punto ON archivos (punto_id)",
  "CREATE TABLE IF NOT EXISTS notas ( id TEXT PRIMARY KEY, punto_id TEXT NOT NULL, autor TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'nota', texto TEXT NOT NULL, resuelta INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_notas_punto ON notas (punto_id)",
  "CREATE TABLE IF NOT EXISTS mesas ( id TEXT PRIMARY KEY, fecha TEXT NOT NULL, eje INTEGER NOT NULL, puntos TEXT NOT NULL DEFAULT '[]', resumen TEXT NOT NULL DEFAULT '', acuerdos TEXT NOT NULL DEFAULT '', autor TEXT NOT NULL, creado TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS historial ( id INTEGER PRIMARY KEY AUTOINCREMENT, tabla TEXT NOT NULL, registro TEXT NOT NULL, campo TEXT NOT NULL, antes TEXT, despues TEXT, autor TEXT NOT NULL, creado TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_historial_registro ON historial (registro)",
  // Los títulos de los puntos son los del pliego, que es público. Clasificaciones,
  // resúmenes y responsables se capturan desde el sitio, no viven en este código.
  "INSERT OR IGNORE INTO puntos (id, eje, orden, titulo, estado, actualizado) VALUES " +
  "('2.1',2,1,'Agua, insumos y reparación de los sanitarios','tratado',datetime('now'))," +
  "('2.2',2,2,'Sanitarios cerrados con llave o de uso exclusivo','tratado',datetime('now'))," +
  "('2.3',2,3,'Sanitarios neutros','tratado',datetime('now'))," +
  "('2.4',2,4,'Transparencia del comedor','por_tratar',datetime('now'))," +
  "('2.5',2,5,'Comedor: servicio, calidad, capacidad y precios','por_tratar',datetime('now'))," +
  "('2.6',2,6,'Conectividad inalámbrica','por_tratar',datetime('now'))," +
  "('2.7',2,7,'Software y recursos bibliográficos','por_tratar',datetime('now'))," +
  "('2.8',2,8,'Acervo bibliográfico y biblioteca','por_tratar',datetime('now'))," +
  "('2.9',2,9,'Agua potable y bebederos','por_tratar',datetime('now'))," +
  "('2.10',2,10,'Espacios estudiantiles y desalojos','en_pausa',datetime('now'))," +
  "('2.11',2,11,'Servicio médico','por_tratar',datetime('now'))," +
  "('2.12',2,12,'Infraestructura deportiva','por_tratar',datetime('now'))," +
  "('2.13',2,13,'Material deportivo','por_tratar',datetime('now'))," +
  "('2.14',2,14,'Accesibilidad e instructivo deportivo','por_tratar',datetime('now'))," +
  "('3.1',3,1,'Diagnóstico técnico estructural','por_tratar',datetime('now'))," +
  "('3.2',3,2,'Protección civil','por_tratar',datetime('now'))," +
  "('3.3',3,3,'Seguridad en los alrededores','por_tratar',datetime('now'))," +
  "('3.4',3,4,'Laboratorios de docencia e investigación','por_tratar',datetime('now'))," +
  "('3.5',3,5,'Edificio de Ciencia y Tecnología','por_tratar',datetime('now'))," +
  "('3.6',3,6,'Publicación de información','por_tratar',datetime('now'))," +
  "('3.7',3,7,'Mecanismo de seguimiento','por_tratar',datetime('now'))," +
  "('3.8',3,8,'Permanencia de los acuerdos','por_tratar',datetime('now'))"
];
let baseLista = false;
async function prepararBase(env) {
  if (baseLista) return;
  await env.DB.batch(ESQUEMA.map((q) => env.DB.prepare(q)));
  // Columnas agregadas después de la primera versión.
  const cols = (await env.DB.prepare("PRAGMA table_info(puntos)").all()).results.map((c) => c.name);
  for (const c of ["exigencia", "respuesta"]) {
    if (!cols.includes(c)) await env.DB.prepare(`ALTER TABLE puntos ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`).run();
  }
  const colsA = (await env.DB.prepare("PRAGMA table_info(archivos)").all()).results.map((c) => c.name);
  if (!colsA.includes("resumen")) await env.DB.prepare("ALTER TABLE archivos ADD COLUMN resumen TEXT NOT NULL DEFAULT ''").run();
  baseLista = true;
}

/* ---------- Valores permitidos ---------- */

const CLASIFICACION = ["suficiente", "parcial", "insuficiente", "sin_respuesta", "sin_clasificar"];
const ESTADO_PUNTO = ["por_tratar", "en_mesa", "tratado", "en_seguimiento", "cumplido", "incumplido", "en_pausa"];
const ESTADO_COMP = ["pendiente", "cumplido", "vencido", "modificado"];
const TIPO_ARCHIVO = ["analisis", "oficial", "minuta", "evidencia", "presentacion", "otro"];
const USO = ["interno", "publicable"];
const TIPO_NOTA = ["nota", "pregunta", "acuerdo", "tarea"];
const ROLES = ["admin", "editor", "lector"];
const MIME = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword", xls: "application/vnd.ms-excel", odt: "application/vnd.oasis.opendocument.text",
  txt: "text/plain", csv: "text/csv", md: "text/markdown", zip: "application/zip",
  mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "video/mp4",
};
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
  "otpauth://totp/" + encodeURIComponent("Seguimiento UAM-I:" + usuario) + "?secret=" + sec +
  "&issuer=" + encodeURIComponent("Seguimiento UAM-I") + "&digits=6&period=30";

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
    "SELECT p.id, p.usuario, p.alias, p.rol, p.totp <> '' AS con_codigo, f.expira FROM fichas f JOIN personas p ON p.id = f.persona WHERE f.ficha = ?1 AND p.activa = 1"
  ).bind(await sha256Hex(trae)).first();
  if (!f || new Date(f.expira) <= new Date()) return null;
  return f;
}

const puedeEditar = (yo) => yo.rol === "admin" || yo.rol === "editor";
const exigirEditor = (yo) => { if (!puedeEditar(yo)) falla(403, "Tu rol no permite hacer este cambio."); };
const exigirAdmin = (yo) => { if (yo.rol !== "admin") falla(403, "Solo la administración puede hacer esto."); };

/* ---------- Rutas abiertas: instalación, invitaciones e ingreso ---------- */

async function estado(pet, env) {
  const f = await env.DB.prepare("SELECT COUNT(*) AS n FROM personas WHERE activa = 1").first();
  return { ok: true, instalado: f.n > 0, archivos: almacen(env), tope_mb: Math.round(topeArchivo(env) / 1048576), secreto: !!(env.SECRETO && env.SECRETO.length >= 20) };
}

// Crea la primera cuenta de administración. Solo funciona mientras no exista
// ninguna cuenta activa y con la CLAVE_INSTALACION que se puso como secreto.
async function instalar(pet, env) {
  const c = await cuerpo(pet);
  if (!env.CLAVE_INSTALACION) falla(503, "Falta configurar CLAVE_INSTALACION en el servidor.");
  // Se compara sin distinguir mayúsculas, acentos ni espacios de más: es una
  // clave de un solo uso y lo importante es que se pueda escribir sin tropiezos.
  const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!mismaClave(norm(c.clave), norm(env.CLAVE_INSTALACION))) falla(401, "Clave de instalación incorrecta.");
  const f = await env.DB.prepare("SELECT COUNT(*) AS n FROM personas WHERE activa = 1").first();
  if (f.n > 0) falla(409, "El sitio ya está instalado. Pide una invitación a la administración.");
  const t = alAzarHex(24);
  await env.DB.prepare("INSERT INTO invitaciones (clave, tipo, rol, creada, expira) VALUES (?1,'alta','admin',?2,?3)")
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
  const t = new URL(pet.url).searchParams.get("t");
  const inv = await leerInvitacion(env, t);
  let usuario = "";
  if (inv.tipo === "restablecer") {
    const p = await env.DB.prepare("SELECT usuario FROM personas WHERE id = ?1").bind(inv.persona).first();
    usuario = p ? p.usuario : "";
  }
  return { ok: true, tipo: inv.tipo, rol: inv.rol, usuario };
}

// Invitación o restablecimiento: la persona elige usuario, alias y contraseña.
// La cuenta queda activa de inmediato y se abre sesión. Sin código de app: el
// segundo paso es opcional y cada quien lo puede activar después.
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
      await env.DB.prepare("INSERT INTO personas (id, usuario, alias, rol, sal, verificador, totp, activa, invitacion, creada) VALUES (?1,?2,?3,?4,?5,?6,'',1,?7,?8)")
        .bind(personaId, usuario, alias, inv.rol, sal, verificador, claveInv, ahora()).run();
    } catch (e) { falla(409, "Ese usuario ya existe. Elige otro."); }
    await env.DB.prepare("UPDATE invitaciones SET usada = 1 WHERE clave = ?1").bind(claveInv).run();
  } else {
    if (!(await env.DB.prepare("SELECT id FROM personas WHERE id = ?1").bind(inv.persona).first())) falla(410, "La cuenta ya no existe.");
    personaId = inv.persona;
    await env.DB.batch([
      env.DB.prepare("UPDATE personas SET sal = ?2, verificador = ?3, totp = '', activa = 1 WHERE id = ?1").bind(personaId, sal, verificador),
      env.DB.prepare("DELETE FROM fichas WHERE persona = ?1").bind(personaId),
      env.DB.prepare("UPDATE invitaciones SET usada = 1 WHERE clave = ?1").bind(claveInv),
    ]);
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
  if (!f || !mismaClave(dado, esperado)) {
    await apuntarFallo(env, usuario);
    falla(401, "Usuario o contraseña incorrectos.");
  }
  // Solo las cuentas que activaron la app de códigos piden el código.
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

/* ---------- Descarga con enlace firmado (sin sesión, caduca en 5 minutos) ---------- */

async function descargar(pet, env, id) {
  const u = new URL(pet.url);
  const e = u.searchParams.get("e") || "", f = u.searchParams.get("f") || "";
  if (!/^\d+$/.test(e) || Number(e) < Date.now()) falla(410, "El enlace caducó. Vuelve a pedir la descarga desde el sitio.");
  if (!mismaClave(f, await hmacHex(secreto(env), "descarga:" + id + ":" + e))) falla(403, "Enlace no válido.");
  const a = await env.DB.prepare("SELECT nombre, llave, mime FROM archivos WHERE id = ?1").bind(id).first();
  if (!a) falla(404, "No existe ese archivo.");
  const cuerpoArchivo = await leerObjeto(env, a.llave);
  if (!cuerpoArchivo) falla(404, "No existe ese archivo.");
  return new Response(cuerpoArchivo, {
    headers: {
      "Content-Type": a.mime,
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(a.nombre),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/* ---------- Rutas con sesión ---------- */

async function yo(pet, env, quien) {
  return { id: quien.id, usuario: quien.usuario, alias: quien.alias, rol: quien.rol, con_codigo: !!quien.con_codigo };
}

async function personas(pet, env, quien) {
  const cols = quien.rol === "admin" ? "id, usuario, alias, rol, activa, creada" : "id, alias, rol, activa";
  const { results } = await env.DB.prepare(`SELECT ${cols} FROM personas WHERE activa = 1 OR ?1 = 'admin' ORDER BY alias`).bind(quien.rol).all();
  return results;
}

async function editarPersona(pet, env, quien) {
  const c = await cuerpo(pet);
  const id = texto(c.id, 64);
  const p = await env.DB.prepare("SELECT id, rol FROM personas WHERE id = ?1").bind(id).first();
  if (!p) falla(404, "No existe esa cuenta.");
  const sets = [], vals = [];
  if (c.alias !== undefined) {
    if (id !== quien.id && quien.rol !== "admin") falla(403, "Solo puedes cambiar tu propio alias.");
    const alias = texto(c.alias, 40); if (!alias) falla(400, "El alias no puede quedar vacío.");
    sets.push("alias = ?"); vals.push(alias);
  }
  if (c.rol !== undefined || c.activa !== undefined) {
    exigirAdmin(quien);
    if (id === quien.id) falla(400, "No puedes cambiar tu propio rol ni desactivarte. Pídeselo a otra persona de administración.");
    if (c.rol !== undefined) { sets.push("rol = ?"); vals.push(elegir(c.rol, ROLES, "rol")); }
    if (c.activa !== undefined) { sets.push("activa = ?"); vals.push(c.activa ? 1 : 0); }
  }
  if (!sets.length) falla(400, "Nada que cambiar.");
  const ordenes = [env.DB.prepare(`UPDATE personas SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id)];
  if (c.activa === false || c.activa === 0) ordenes.push(env.DB.prepare("DELETE FROM fichas WHERE persona = ?1").bind(id));
  await env.DB.batch(ordenes);
  return { ok: true };
}

async function crearInvitacion(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const tipo = elegir(c.tipo || "alta", ["alta", "restablecer"], "tipo");
  let rol = "lector", persona = "";
  if (tipo === "alta") rol = elegir(c.rol || "lector", ROLES, "rol");
  else {
    persona = texto(c.persona, 64);
    if (!(await env.DB.prepare("SELECT id FROM personas WHERE id = ?1").bind(persona).first())) falla(404, "No existe esa cuenta.");
  }
  const t = alAzarHex(24);
  const expira = new Date(Date.now() + VIDA_INVITACION).toISOString();
  await env.DB.prepare("INSERT INTO invitaciones (clave, tipo, rol, persona, creada_por, creada, expira) VALUES (?1,?2,?3,?4,?5,?6,?7)")
    .bind(await sha256Hex(t), tipo, rol, persona, quien.id, ahora(), expira).run();
  return { ok: true, invitacion: t, expira };
}

// Alta directa desde administración: la cuenta queda activa de inmediato con la
// contraseña que elige la administración. Devuelve la clave para la app de
// códigos, que la administración entrega a la persona por un canal seguro.
async function crearPersona(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const usuario = texto(c.usuario, 40).toLowerCase();
  const alias = texto(c.alias, 40);
  const rol = elegir(c.rol || "lector", ROLES, "rol");
  const sal = texto(c.sal, 64), derivada = texto(c.derivada, 200);
  if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) falla(400, "El usuario admite de 3 a 40 letras minúsculas, números, punto o guion.");
  if (!alias) falla(400, "Falta el alias.");
  if (!/^[0-9a-f]{32}$/.test(sal) || !/^[0-9a-f]{64}$/.test(derivada)) falla(400, "Faltan datos de la contraseña.");
  try {
    await env.DB.prepare("INSERT INTO personas (id, usuario, alias, rol, sal, verificador, totp, activa, invitacion, creada) VALUES (?1,?2,?3,?4,?5,?6,'',1,'',?7)")
      .bind(nuevoId(), usuario, alias, rol, sal, await verificadorDe(derivada, sal, env), ahora()).run();
  } catch (e) { falla(409, "Ese usuario ya existe. Elige otro."); }
  return { ok: true, usuario };
}

// Cambio de contraseña desde la propia cuenta: pide la contraseña actual y un código.
async function cambiarClave(pet, env, quien) {
  const c = await cuerpo(pet);
  const p = await env.DB.prepare("SELECT sal, verificador, totp FROM personas WHERE id = ?1").bind(quien.id).first();
  if (await frenado(env, quien.usuario)) falla(429, "Demasiados intentos fallidos. Espera 15 minutos.");
  const ok = mismaClave(await verificadorDe(texto(c.derivada_actual, 200), p.sal, env), p.verificador) && (!p.totp || (await totpValido(p.totp, c.codigo)));
  if (!ok) { await apuntarFallo(env, quien.usuario); falla(401, "Contraseña actual o código incorrectos."); }
  const sal = texto(c.sal, 64), derivada = texto(c.derivada, 200);
  if (!/^[0-9a-f]{32}$/.test(sal) || !/^[0-9a-f]{64}$/.test(derivada)) falla(400, "Faltan datos de la contraseña nueva.");
  await env.DB.prepare("UPDATE personas SET sal = ?2, verificador = ?3 WHERE id = ?1").bind(quien.id, sal, await verificadorDe(derivada, sal, env)).run();
  return { ok: true };
}

// App de códigos opcional: activarla (paso 1 da la clave, paso 2 confirma) o quitarla.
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
  const p = await env.DB.prepare("SELECT sal, verificador, totp FROM personas WHERE id = ?1").bind(quien.id).first();
  if (await frenado(env, quien.usuario)) falla(429, "Demasiados intentos fallidos. Espera 15 minutos.");
  if (!mismaClave(await verificadorDe(texto(c.derivada_actual, 200), p.sal, env), p.verificador)) { await apuntarFallo(env, quien.usuario); falla(401, "Contraseña incorrecta."); }
  await env.DB.prepare("UPDATE personas SET totp = '' WHERE id = ?1").bind(quien.id).run();
  return { ok: true };
}

/* ----- Puntos ----- */

const CAMPOS_PUNTO = { clasificacion: 40, estado: 40, responsable: 60, resumen: 4000, proxima_accion: 2000, exigencia: 20000, respuesta: 30000 };

function limpiarPunto(cambios) {
  const s = {};
  for (const k of Object.keys(CAMPOS_PUNTO)) if (cambios[k] !== undefined) s[k] = texto(cambios[k], CAMPOS_PUNTO[k]);
  if (s.clasificacion !== undefined) elegir(s.clasificacion, CLASIFICACION, "clasificación");
  if (s.estado !== undefined) elegir(s.estado, ESTADO_PUNTO, "estado");
  return s;
}

function ordenesHistorial(env, tabla, id, antes, despues, autor) {
  const t = ahora(), o = [];
  for (const k of Object.keys(despues)) {
    const a = antes[k] == null ? "" : String(antes[k]), d = despues[k] == null ? "" : String(despues[k]);
    if (a !== d) o.push(env.DB.prepare("INSERT INTO historial (tabla, registro, campo, antes, despues, autor, creado) VALUES (?1,?2,?3,?4,?5,?6,?7)")
      .bind(tabla, id, k, antes[k] ?? null, despues[k] ?? null, autor, t));
  }
  return o;
}

// Todo lo que el tablero y las fichas necesitan, en una sola respuesta (una sola ida y vuelta).
async function verTodo(pet, env, quien) {
  const [perfiles, puntos, compromisos, notas, archivos] = await Promise.all([
    personas(pet, env, quien), verPuntos(pet, env), verCompromisos(pet, env), verNotas(pet, env), verArchivos(pet, env),
  ]);
  return { perfiles, puntos, compromisos, notas, archivos };
}

async function verPuntos(pet, env) {
  const { results } = await env.DB.prepare("SELECT * FROM puntos ORDER BY eje, orden").all();
  return results;
}

async function editarPunto(pet, env, quien) {
  exigirEditor(quien);
  const c = await cuerpo(pet);
  const id = texto(c.id, 10);
  const antes = await env.DB.prepare("SELECT * FROM puntos WHERE id = ?1").bind(id).first();
  if (!antes) falla(404, "Ese punto no existe.");
  const s = limpiarPunto(c.cambios || {});
  if (!Object.keys(s).length) falla(400, "Nada que cambiar.");
  const cols = Object.keys(s);
  await env.DB.batch([
    env.DB.prepare(`UPDATE puntos SET ${cols.map((k) => k + " = ?").join(", ")}, actualizado = ?, actualizado_por = ? WHERE id = ?`).bind(...cols.map((k) => s[k]), ahora(), quien.id, id),
    ...ordenesHistorial(env, "puntos", id, antes, s, quien.id),
  ]);
  return await env.DB.prepare("SELECT * FROM puntos WHERE id = ?1").bind(id).first();
}

// Carga de un archivo JSON con clasificaciones y resúmenes (solo administración).
async function importarPuntos(pet, env, quien) {
  exigirAdmin(quien);
  const lista = await cuerpo(pet);
  if (!Array.isArray(lista) || lista.length > 60) falla(400, "Se esperaba una lista de puntos.");
  const o = [];
  for (const x of lista) {
    const id = texto(x && x.id, 10);
    const s = limpiarPunto(x || {});
    const cols = Object.keys(s);
    if (!id || !cols.length) continue;
    o.push(env.DB.prepare(`UPDATE puntos SET ${cols.map((k) => k + " = ?").join(", ")}, actualizado = ?, actualizado_por = ? WHERE id = ?`).bind(...cols.map((k) => s[k]), ahora(), quien.id, id));
  }
  if (o.length) await env.DB.batch(o);
  return { ok: true, actualizados: o.length };
}

/* ----- Compromisos ----- */

async function verCompromisos(pet, env) {
  const punto = new URL(pet.url).searchParams.get("punto");
  const q = punto
    ? env.DB.prepare("SELECT * FROM compromisos WHERE punto_id = ?1 ORDER BY fecha_limite IS NULL, fecha_limite").bind(punto)
    : env.DB.prepare("SELECT * FROM compromisos ORDER BY fecha_limite IS NULL, fecha_limite");
  return (await q.all()).results;
}

async function crearCompromiso(pet, env, quien) {
  exigirEditor(quien);
  const c = await cuerpo(pet);
  const punto = texto(c.punto_id, 10);
  if (!(await env.DB.prepare("SELECT id FROM puntos WHERE id = ?1").bind(punto).first())) falla(404, "Ese punto no existe.");
  const descripcion = texto(c.descripcion, 2000); if (!descripcion) falla(400, "Falta la descripción.");
  const id = nuevoId(), t = ahora();
  await env.DB.prepare("INSERT INTO compromisos (id, punto_id, descripcion, responsable_institucional, fecha_limite, evidencia_requerida, estado, creado_por, creado, actualizado) VALUES (?1,?2,?3,?4,?5,?6,'pendiente',?7,?8,?8)")
    .bind(id, punto, descripcion, texto(c.responsable_institucional, 200), fecha(c.fecha_limite), texto(c.evidencia_requerida, 500), quien.id, t).run();
  return await env.DB.prepare("SELECT * FROM compromisos WHERE id = ?1").bind(id).first();
}

async function editarCompromiso(pet, env, quien) {
  exigirEditor(quien);
  const c = await cuerpo(pet);
  const id = texto(c.id, 64), x = c.cambios || {};
  const antes = await env.DB.prepare("SELECT * FROM compromisos WHERE id = ?1").bind(id).first();
  if (!antes) falla(404, "Ese compromiso no existe.");
  const s = {};
  if (x.estado !== undefined) s.estado = elegir(x.estado, ESTADO_COMP, "estado");
  if (x.evidencia_archivo !== undefined) {
    s.evidencia_archivo = x.evidencia_archivo ? texto(x.evidencia_archivo, 64) : null;
    if (s.evidencia_archivo && !(await env.DB.prepare("SELECT id FROM archivos WHERE id = ?1").bind(s.evidencia_archivo).first())) falla(400, "Ese archivo de evidencia no existe.");
  }
  if (x.descripcion !== undefined) { s.descripcion = texto(x.descripcion, 2000); if (!s.descripcion) falla(400, "La descripción no puede quedar vacía."); }
  if (x.responsable_institucional !== undefined) s.responsable_institucional = texto(x.responsable_institucional, 200);
  if (x.evidencia_requerida !== undefined) s.evidencia_requerida = texto(x.evidencia_requerida, 500);
  if (x.fecha_limite !== undefined) s.fecha_limite = fecha(x.fecha_limite);
  const final = { ...antes, ...s };
  if (final.estado === "cumplido" && !final.evidencia_archivo) falla(400, "Nada se marca como cumplido sin un archivo de evidencia.");
  const cols = Object.keys(s); if (!cols.length) falla(400, "Nada que cambiar.");
  await env.DB.batch([
    env.DB.prepare(`UPDATE compromisos SET ${cols.map((k) => k + " = ?").join(", ")}, actualizado = ? WHERE id = ?`).bind(...cols.map((k) => s[k]), ahora(), id),
    ...ordenesHistorial(env, "compromisos", id, antes, s, quien.id),
  ]);
  return await env.DB.prepare("SELECT * FROM compromisos WHERE id = ?1").bind(id).first();
}

/* ----- Archivos ----- */

async function verArchivos(pet, env) {
  const punto = new URL(pet.url).searchParams.get("punto");
  const cols = "id, punto_id, eje, nombre, tipo, uso, tamano, subido_por, creado, resumen";
  const q = punto
    ? env.DB.prepare(`SELECT ${cols} FROM archivos WHERE punto_id = ?1 ORDER BY creado DESC`).bind(punto)
    : env.DB.prepare(`SELECT ${cols} FROM archivos ORDER BY creado DESC`);
  return (await q.all()).results;
}

async function subirArchivo(pet, env, quien) {
  exigirEditor(quien);
  if (!almacen(env)) falla(501, "El servidor no tiene conectado un almacén de archivos (R2 o KV).");
  const tope = topeArchivo(env), topeMb = Math.round(tope / 1048576);
  const u = new URL(pet.url).searchParams;
  const nombre = texto(u.get("nombre"), 160).replace(/[\\/\u0000-\u001f]/g, "_");
  const ext = (nombre.split(".").pop() || "").toLowerCase();
  if (!nombre || !MIME[ext]) falla(415, "Tipo de archivo no admitido. Se aceptan PDF, imágenes, documentos de Office, texto, audio, video y ZIP.");
  const eje = Number(u.get("eje")); if (![2, 3].includes(eje)) falla(400, "Eje no válido.");
  let punto = texto(u.get("punto"), 10) || null;
  if (punto) {
    const p = await env.DB.prepare("SELECT eje FROM puntos WHERE id = ?1").bind(punto).first();
    if (!p) falla(404, "Ese punto no existe.");
  }
  const tipo = elegir(u.get("tipo") || "otro", TIPO_ARCHIVO, "tipo");
  const uso = elegir(u.get("uso") || "interno", USO, "uso");
  const largo = Number(pet.headers.get("Content-Length") || 0);
  if (largo > tope) falla(413, `El archivo pasa de ${topeMb} MB.`);
  const datos = await pet.arrayBuffer();
  if (!datos.byteLength) falla(400, "El archivo llegó vacío.");
  if (datos.byteLength > tope) falla(413, `El archivo pasa de ${topeMb} MB.`);
  const id = nuevoId();
  const llave = `${eje}/${punto || "general"}/${id}.${ext}`;
  await guardarObjeto(env, llave, datos, MIME[ext]);
  try {
    await env.DB.prepare("INSERT INTO archivos (id, punto_id, eje, nombre, llave, tipo, uso, tamano, mime, subido_por, creado) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)")
      .bind(id, punto, eje, nombre, llave, tipo, uso, datos.byteLength, MIME[ext], quien.id, ahora()).run();
  } catch (e) { await borrarObjeto(env, llave); throw e; }
  return { id, punto_id: punto, eje, nombre, tipo, uso, tamano: datos.byteLength, subido_por: quien.id, creado: ahora() };
}

async function editarArchivo(pet, env, quien) {
  exigirEditor(quien);
  const c = await cuerpo(pet);
  const s = {};
  if (c.uso !== undefined) s.uso = elegir(c.uso, USO, "uso");
  if (c.tipo !== undefined) s.tipo = elegir(c.tipo, TIPO_ARCHIVO, "tipo");
  if (c.resumen !== undefined) s.resumen = texto(c.resumen, 6000);
  const cols = Object.keys(s); if (!cols.length) falla(400, "Nada que cambiar.");
  const id = texto(c.id, 64);
  if (!(await env.DB.prepare("SELECT id FROM archivos WHERE id = ?1").bind(id).first())) falla(404, "No existe ese archivo.");
  await env.DB.prepare(`UPDATE archivos SET ${cols.map((k) => k + " = ?").join(", ")} WHERE id = ?`).bind(...cols.map((k) => s[k]), id).run();
  return { ok: true };
}

async function borrarArchivo(pet, env, quien) {
  exigirAdmin(quien);
  const c = await cuerpo(pet);
  const a = await env.DB.prepare("SELECT llave FROM archivos WHERE id = ?1").bind(texto(c.id, 64)).first();
  if (!a) falla(404, "No existe ese archivo.");
  const usado = await env.DB.prepare("SELECT id FROM compromisos WHERE evidencia_archivo = ?1").bind(texto(c.id, 64)).first();
  if (usado) falla(409, "Ese archivo es evidencia de un compromiso. Cambia primero la evidencia.");
  await env.DB.prepare("DELETE FROM archivos WHERE id = ?1").bind(texto(c.id, 64)).run();
  await borrarObjeto(env, a.llave);
  return { ok: true };
}

async function enlaceArchivo(pet, env) {
  const id = texto(new URL(pet.url).searchParams.get("id"), 64);
  if (!(await env.DB.prepare("SELECT id FROM archivos WHERE id = ?1").bind(id).first())) falla(404, "No existe ese archivo.");
  const e = String(Date.now() + VIDA_ENLACE);
  const f = await hmacHex(secreto(env), "descarga:" + id + ":" + e);
  return { url: new URL(`/descarga/${id}?e=${e}&f=${f}`, pet.url).toString() };
}

/* ----- Anotaciones ----- */

async function verNotas(pet, env) {
  const punto = new URL(pet.url).searchParams.get("punto");
  const q = punto
    ? env.DB.prepare("SELECT * FROM notas WHERE punto_id = ?1 ORDER BY creado DESC").bind(punto)
    : env.DB.prepare("SELECT * FROM notas ORDER BY creado DESC");
  return (await q.all()).results.map((n) => ({ ...n, resuelta: !!n.resuelta }));
}

async function crearNota(pet, env, quien) {
  const c = await cuerpo(pet);
  const punto = texto(c.punto_id, 10);
  if (!(await env.DB.prepare("SELECT id FROM puntos WHERE id = ?1").bind(punto).first())) falla(404, "Ese punto no existe.");
  const t = texto(c.texto, 5000); if (!t) falla(400, "La anotación está vacía.");
  const n = { id: nuevoId(), punto_id: punto, autor: quien.id, tipo: elegir(c.tipo || "nota", TIPO_NOTA, "tipo"), texto: t, resuelta: false, creado: ahora() };
  await env.DB.prepare("INSERT INTO notas (id, punto_id, autor, tipo, texto, resuelta, creado) VALUES (?1,?2,?3,?4,?5,0,?6)").bind(n.id, n.punto_id, n.autor, n.tipo, n.texto, n.creado).run();
  return n;
}

async function notaPropia(env, quien, id) {
  const n = await env.DB.prepare("SELECT autor FROM notas WHERE id = ?1").bind(id).first();
  if (!n) falla(404, "No existe esa anotación.");
  if (n.autor !== quien.id && quien.rol !== "admin") falla(403, "Solo quien la escribió o la administración puede cambiarla.");
}

async function editarNota(pet, env, quien) {
  const c = await cuerpo(pet); const id = texto(c.id, 64);
  await notaPropia(env, quien, id);
  await env.DB.prepare("UPDATE notas SET resuelta = ?2 WHERE id = ?1").bind(id, c.resuelta ? 1 : 0).run();
  return { ok: true };
}

async function borrarNota(pet, env, quien) {
  const c = await cuerpo(pet); const id = texto(c.id, 64);
  await notaPropia(env, quien, id);
  await env.DB.prepare("DELETE FROM notas WHERE id = ?1").bind(id).run();
  return { ok: true };
}

/* ----- Sesiones de la mesa ----- */

async function verMesas(pet, env) {
  const { results } = await env.DB.prepare("SELECT * FROM mesas ORDER BY fecha DESC, creado DESC").all();
  return results.map((m) => ({ ...m, puntos: JSON.parse(m.puntos || "[]") }));
}

async function crearMesa(pet, env, quien) {
  exigirEditor(quien);
  const c = await cuerpo(pet);
  const f = fecha(c.fecha); if (!f) falla(400, "Falta la fecha.");
  const eje = Number(c.eje); if (![2, 3].includes(eje)) falla(400, "Eje no válido.");
  const puntos = (Array.isArray(c.puntos) ? c.puntos : []).map((x) => texto(x, 10)).filter((x) => /^\d\.\d{1,2}$/.test(x)).slice(0, 30);
  const m = { id: nuevoId(), fecha: f, eje, puntos, resumen: texto(c.resumen, 8000), acuerdos: texto(c.acuerdos, 8000), autor: quien.id, creado: ahora() };
  await env.DB.prepare("INSERT INTO mesas (id, fecha, eje, puntos, resumen, acuerdos, autor, creado) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)")
    .bind(m.id, m.fecha, m.eje, JSON.stringify(m.puntos), m.resumen, m.acuerdos, m.autor, m.creado).run();
  return m;
}

/* ----- Historial (solo lectura: nadie lo edita ni lo borra desde fuera) ----- */

async function verHistorial(pet, env) {
  const regs = (new URL(pet.url).searchParams.get("registros") || "").split(",").map((x) => texto(x, 64)).filter(Boolean).slice(0, 80);
  if (!regs.length) return [];
  const { results } = await env.DB.prepare(`SELECT * FROM historial WHERE registro IN (${regs.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 200`).bind(...regs).all();
  return results;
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
};

const CON_SESION = {
  "GET /api/yo": yo,
  "GET /api/personas": personas,
  "POST /api/personas/editar": editarPersona,
  "POST /api/invitaciones": crearInvitacion,
  "POST /api/personas/crear": crearPersona,
  "POST /api/clave": cambiarClave,
  "POST /api/codigo/activar": codigoActivar,
  "POST /api/codigo/quitar": codigoQuitar,
  "GET /api/todo": verTodo,
  "GET /api/puntos": verPuntos,
  "POST /api/puntos/editar": editarPunto,
  "POST /api/puntos/importar": importarPuntos,
  "GET /api/compromisos": verCompromisos,
  "POST /api/compromisos": crearCompromiso,
  "POST /api/compromisos/editar": editarCompromiso,
  "GET /api/archivos": verArchivos,
  "POST /api/archivos": subirArchivo,
  "POST /api/archivos/editar": editarArchivo,
  "POST /api/archivos/borrar": borrarArchivo,
  "GET /api/archivos/enlace": enlaceArchivo,
  "GET /api/notas": verNotas,
  "POST /api/notas": crearNota,
  "POST /api/notas/editar": editarNota,
  "POST /api/notas/borrar": borrarNota,
  "GET /api/mesas": verMesas,
  "POST /api/mesas": crearMesa,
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
      return new Response(JSON.stringify(res), { headers: cabeceras(pet, env) });
    } catch (e) {
      if (e instanceof Falla) return new Response(JSON.stringify({ error: e.message }), { status: e.estado, headers: cabeceras(pet, env) });
      console.error("fallo en " + clave + ": " + (e && e.stack || e));
      const msg = /CHECK constraint/.test(String(e)) ? "Nada se marca como cumplido sin un archivo de evidencia." : "El servidor no pudo completar la operación.";
      return new Response(JSON.stringify({ error: msg }), { status: 500, headers: cabeceras(pet, env) });
    }
  },
};

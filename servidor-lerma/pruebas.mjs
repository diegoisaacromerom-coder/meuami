// Pruebas contra el servidor local de Lerma (npm run local en otra terminal, base vacía).
// Uso: node pruebas.mjs [http://localhost:8788]
import { webcrypto as wc } from "node:crypto";

const BASE = process.argv[2] || "http://localhost:8788";
const CLAVE_INSTALACION = process.env.CLAVE_INSTALACION || "instalar-pruebas";
let fallos = 0, total = 0;
const ok = (cond, msg) => { total++; if (!cond) { fallos++; console.log("  FALLA:", msg); } else console.log("  ok:", msg); };

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function derivar(clave, sal, vueltas = 310000) {
  const base = await wc.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
  const salB = Uint8Array.from(sal.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await wc.subtle.deriveBits({ name: "PBKDF2", salt: salB, iterations: vueltas, hash: "SHA-256" }, base, 256));
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32(s) { let bits = 0, v = 0; const o = []; for (const c of s) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(o); }
async function totp(sec, desfase = 0) {
  const k = await wc.subtle.importKey("raw", b32(sec), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const paso = Math.floor(Date.now() / 30000) + desfase; const buf = new ArrayBuffer(8); const dv = new DataView(buf);
  dv.setUint32(0, Math.floor(paso / 2 ** 32)); dv.setUint32(4, paso >>> 0);
  const f = new Uint8Array(await wc.subtle.sign("HMAC", k, buf)); const d = f[19] & 15;
  return String((((f[d] & 127) << 24) | (f[d + 1] << 16) | (f[d + 2] << 8) | f[d + 3]) % 1e6).padStart(6, "0");
}

async function api(ruta, { metodo = "GET", cuerpo, ficha, crudo, tipo } = {}) {
  const h = { Origin: "https://meuami.org" };
  if (ficha) h["X-Sesion"] = ficha;
  if (cuerpo !== undefined) h["Content-Type"] = "application/json";
  if (crudo) h["Content-Type"] = tipo || "application/octet-stream";
  const r = await fetch(BASE + ruta, { method: crudo || cuerpo !== undefined ? "POST" : metodo, headers: h, body: crudo || (cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined) });
  let j = null; try { j = await r.json(); } catch (e) { /* binario */ }
  return { s: r.status, j, r };
}

async function cuentaPorInvitacion(t, usuario, alias, clave) {
  const sal = hex(wc.getRandomValues(new Uint8Array(16)));
  const a = await api("/api/invitacion/aceptar", { cuerpo: { t, usuario, alias, sal, derivada: await derivar(clave, sal) } });
  return { a, c: a, ficha: a.j && a.j.ficha };
}
async function entrar(usuario, clave, secreto) {
  const s = await api("/api/sal", { cuerpo: { usuario } });
  return api("/api/ingreso", { cuerpo: { usuario, derivada: await derivar(clave, s.j.sal, s.j.vueltas), codigo: secreto ? await totp(secreto) : "" } });
}

const ADMIN_CLAVE = "contrasena-admin-larga";

console.log("Instalación");
ok((await api("/api/estado")).j.instalado === false, "estado: sin instalar");
ok((await api("/api/instalar", { cuerpo: { clave: "mal" } })).s === 401, "instalar con clave mala se rechaza");
const ins = await api("/api/instalar", { cuerpo: { clave: CLAVE_INSTALACION } });
ok(ins.s === 200 && ins.j.invitacion, "instalar con clave correcta da invitación de administración");
const admin = await cuentaPorInvitacion(ins.j.invitacion, "admin.lerma", "Administración", ADMIN_CLAVE);
ok(admin.ficha, "primera cuenta creada con sesión");
ok((await api("/api/instalar", { cuerpo: { clave: CLAVE_INSTALACION } })).s === 409, "no se puede instalar dos veces");
const yoA = (await api("/api/yo", { ficha: admin.ficha })).j;
ok(yoA.admin === true && yoA.permisos.comunicados.borrar, "la primera cuenta administra y tiene todos los permisos");

console.log("Ingreso y código");
ok((await entrar("admin.lerma", ADMIN_CLAVE)).j.ficha, "entra con usuario y contraseña");
ok((await entrar("admin.lerma", "otra")).s === 401, "contraseña mala se rechaza");
const act = await api("/api/codigo/activar", { cuerpo: {}, ficha: admin.ficha });
ok(act.j.uri.startsWith("otpauth://totp/Lerma"), "da la dirección para la app de códigos");
ok((await api("/api/codigo/activar", { cuerpo: { secreto: act.j.secreto, codigo: await totp(act.j.secreto) }, ficha: admin.ficha })).s === 200, "activa la app de códigos");
ok((await entrar("admin.lerma", ADMIN_CLAVE)).j.requiere_codigo, "con la app activada pide el código");
ok((await entrar("admin.lerma", ADMIN_CLAVE, act.j.secreto)).j.ficha, "entra con contraseña y código");

console.log("Secciones");
let secs = (await api("/api/secciones", { ficha: admin.ficha })).j;
ok(secs.length === 2 && secs.every((s) => s.visibilidad === "publica"), "arranca con Comunicados y Documentos públicos");
const si = await api("/api/secciones", { cuerpo: { nombre: "Actas internas de la asamblea", visibilidad: "interna", tipos: ["Acta", "Nota"] }, ficha: admin.ficha });
ok(si.s === 200 && si.j.id === "actas-internas-de-la-asamblea", "crea una sección interna");
const INT = si.j.id;
const sp = await api("/api/secciones", { cuerpo: { nombre: "Galería", visibilidad: "publica" }, ficha: admin.ficha });
ok(sp.s === 200, "crea otra sección pública");

console.log("Cuentas y permisos por sección");
const inv1 = await api("/api/invitaciones", { cuerpo: { tipo: "alta", permisos: { comunicados: { subir: 1 }, [INT]: { ver: 1 } } }, ficha: admin.ficha });
const uno = await cuentaPorInvitacion(inv1.j.invitacion, "prensa.uno", "Prensa", "contrasena-prensa-1");
ok(uno.ficha, "cuenta creada por invitación con permisos ya puestos");
ok((await cuentaPorInvitacion(inv1.j.invitacion, "otro", "Otro", "x".repeat(12))).a.s === 410, "la invitación no sirve dos veces");
const yo1 = (await api("/api/yo", { ficha: uno.ficha })).j;
ok(!yo1.admin && yo1.permisos.comunicados.subir && !yo1.permisos.documentos.subir && yo1.permisos[INT].ver && !yo1.permisos[INT].subir, "recibe justo los permisos de la invitación");
const inv2 = await api("/api/invitaciones", { cuerpo: { tipo: "alta" }, ficha: admin.ficha });
const dos = await cuentaPorInvitacion(inv2.j.invitacion, "lectura.dos", "Lectura", "contrasena-lectura-2");
const secs2 = (await api("/api/secciones", { ficha: dos.ficha })).j;
ok(!secs2.some((s) => s.id === INT), "sin permiso, la sección interna ni aparece");
ok((await api("/api/entradas?seccion=" + INT, { ficha: dos.ficha })).s === 403, "sin permiso no se leen las entradas internas");
ok((await api("/api/invitaciones", { cuerpo: { tipo: "alta" }, ficha: uno.ficha })).s === 403, "quien no administra no invita");
ok((await api("/api/personas", { ficha: uno.ficha })).s === 403, "quien no administra no ve las cuentas");
ok((await api("/api/secciones", { cuerpo: { nombre: "X" }, ficha: uno.ficha })).s === 403, "quien no administra no crea secciones");

console.log("Entradas y publicación directa");
const e1 = await api("/api/entradas", { cuerpo: { seccion: "comunicados", titulo: "Comunicado de prueba", fecha: "2027-01-01", tipo: "Comunicado de asamblea", de: "Asamblea", texto: "Texto <b>con</b> etiquetas" }, ficha: uno.ficha });
ok(e1.s === 200, "con permiso de subir, crea una entrada en Comunicados");
ok((await api("/api/entradas", { cuerpo: { seccion: "documentos", titulo: "No" }, ficha: uno.ficha })).s === 403, "sin permiso no sube en Documentos");
ok((await api("/api/entradas", { cuerpo: { seccion: "comunicados", titulo: "T", tipo: "Inventado" }, ficha: uno.ficha })).s === 400, "el tipo debe existir en la sección");
let pub = (await api("/api/publico")).j;
const com = pub.secciones.find((s) => s.id === "comunicados");
ok(com.entradas.length === 1 && com.entradas[0].titulo === "Comunicado de prueba", "se publica de inmediato en lo público");
ok(!JSON.stringify(pub).includes("prensa.uno") && !("autor" in com.entradas[0]), "lo público no dice quién subió");
const pdf = new TextEncoder().encode("%PDF-1.4\n% prueba\n");
const a1 = await api(`/api/archivos?entrada=${e1.j.id}&nombre=comunicado.pdf`, { crudo: pdf, tipo: "application/pdf", ficha: uno.ficha });
ok(a1.s === 200, "adjunta un PDF a su entrada");
ok((await api(`/api/archivos?entrada=${e1.j.id}&nombre=x.exe`, { crudo: pdf, ficha: uno.ficha })).s === 415, "rechaza tipos de archivo no admitidos");
pub = (await api("/api/publico")).j;
const arch = pub.secciones.find((s) => s.id === "comunicados").entradas[0].archivos[0];
ok(arch && arch.nombre === "comunicado.pdf", "el archivo aparece en lo público");
const dl = await fetch(BASE + "/archivo/" + arch.id);
ok(dl.status === 200 && (await dl.text()).startsWith("%PDF"), "el archivo público se descarga sin cuenta");

const ei = await api("/api/entradas", { cuerpo: { seccion: INT, titulo: "Acta reservada", tipo: "Acta" }, ficha: admin.ficha });
const ai = await api(`/api/archivos?entrada=${ei.j.id}&nombre=acta.pdf`, { crudo: pdf, ficha: admin.ficha });
pub = (await api("/api/publico")).j;
ok(!pub.secciones.some((s) => s.id === INT) && !JSON.stringify(pub).includes("Acta reservada"), "lo interno nunca sale en lo público");
ok((await fetch(BASE + "/archivo/" + ai.j.id)).status === 404, "un archivo interno no se baja por la ruta pública");
ok((await api("/api/archivos/enlace?id=" + ai.j.id, { ficha: dos.ficha })).s === 403, "sin permiso no hay enlace al archivo interno");
const en = await api("/api/archivos/enlace?id=" + ai.j.id, { ficha: uno.ficha });
ok(en.s === 200 && (await fetch(BASE + en.j.url)).status === 200, "con permiso de ver, baja el archivo interno por enlace firmado");
ok((await fetch(BASE + en.j.url.replace(/f=.{4}/, "f=0000"))).status === 403, "un enlace alterado no sirve");
ok((await api("/api/entradas", { cuerpo: { seccion: INT, titulo: "No" }, ficha: uno.ficha })).s === 403, "ver no permite subir en la interna");

console.log("Editar y borrar");
ok((await api("/api/entradas/editar", { cuerpo: { id: e1.j.id, titulo: "Comunicado corregido" }, ficha: uno.ficha })).s === 200, "edita su propia entrada");
const e2 = await api("/api/entradas", { cuerpo: { seccion: "comunicados", titulo: "Aviso de la administración" }, ficha: admin.ficha });
ok((await api("/api/entradas/editar", { cuerpo: { id: e2.j.id, titulo: "X" }, ficha: uno.ficha })).s === 403, "no edita entradas ajenas sin el permiso editar");
ok((await api("/api/entradas/borrar", { cuerpo: { id: e2.j.id }, ficha: uno.ficha })).s === 403, "no borra entradas ajenas sin el permiso borrar");
ok((await api("/api/entradas/editar", { cuerpo: { id: e2.j.id, visible: false }, ficha: admin.ficha })).s === 200, "la administración oculta una entrada");
pub = (await api("/api/publico")).j;
ok(!JSON.stringify(pub).includes("Aviso de la administración"), "una entrada oculta no sale en lo público");
const pe = await api("/api/personas/editar", { cuerpo: { id: yo1.id, permisos: { comunicados: { subir: 1, borrar: 1 }, [INT]: { ver: 0 } } }, ficha: admin.ficha });
ok(pe.s === 200, "la administración cambia los permisos de una cuenta");
ok((await api("/api/entradas/borrar", { cuerpo: { id: e2.j.id }, ficha: uno.ficha })).s === 200, "con el permiso borrar, borra una entrada ajena");
ok((await api("/api/entradas?seccion=" + INT, { ficha: uno.ficha })).s === 403, "al quitarle ver, ya no entra a la interna");
ok((await api("/api/secciones/borrar", { cuerpo: { id: INT }, ficha: admin.ficha })).s === 409, "no se borra una sección con entradas");
ok((await api("/api/secciones/editar", { cuerpo: { id: "galeria", visibilidad: "interna" }, ficha: admin.ficha })).s === 200, "una sección pública pasa a interna");
ok(!(await api("/api/publico")).j.secciones.some((s) => s.id === "galeria"), "y deja de salir en lo público");
ok((await api("/api/secciones/borrar", { cuerpo: { id: "galeria" }, ficha: admin.ficha })).s === 200, "borra una sección vacía");

console.log("Cuentas");
ok((await api("/api/personas/editar", { cuerpo: { id: yoA.id, admin: false }, ficha: admin.ficha })).s === 400, "nadie se quita a sí mismo la administración");
ok((await api("/api/personas/editar", { cuerpo: { id: yo1.id, activa: false }, ficha: admin.ficha })).s === 200, "desactiva una cuenta");
ok((await api("/api/yo", { ficha: uno.ficha })).s === 401, "la cuenta desactivada pierde la sesión");
ok((await entrar("prensa.uno", "contrasena-prensa-1")).s === 401, "y ya no entra");
const rs = await api("/api/invitaciones", { cuerpo: { tipo: "restablecer", persona: yo1.id }, ficha: admin.ficha });
const vi = await api("/api/invitacion?t=" + rs.j.invitacion);
ok(vi.j.tipo === "restablecer" && vi.j.usuario === "prensa.uno", "el enlace de restablecer muestra el usuario");
const nr = await cuentaPorInvitacion(rs.j.invitacion, "", "", "contrasena-nueva-9");
ok(nr.ficha && (await entrar("prensa.uno", "contrasena-nueva-9")).j.ficha, "con el enlace pone contraseña nueva y la cuenta vuelve a entrar");
const hist = (await api("/api/historial", { ficha: admin.ficha })).j;
ok(hist.length > 5 && hist.some((h) => h.accion === "entrada borrada"), "queda historial de cambios");

console.log("Frenos");
for (let i = 0; i < 8; i++) await entrar("lectura.dos", "mala");
ok((await entrar("lectura.dos", "contrasena-lectura-2")).s === 429, "tras 8 fallos se frena la cuenta 15 minutos");
ok((await api("/api/entradas?seccion=comunicados")).s === 401, "sin sesión no se usan las rutas del panel");

console.log(`\n${total - fallos}/${total} pruebas bien`);
process.exit(fallos ? 1 : 0);

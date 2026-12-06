// Pruebas contra el servidor local (npm run local en otra terminal, base vacía).
// Uso: node pruebas.mjs [http://localhost:8787]
import { webcrypto as wc } from "node:crypto";

const BASE = process.argv[2] || "http://localhost:8787";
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

console.log("Instalación");
ok((await api("/api/estado")).j.instalado === false, "estado: sin instalar");
ok((await api("/api/instalar", { cuerpo: { clave: "mal" } })).s === 401, "instalar con clave mala se rechaza");
const ins = await api("/api/instalar", { cuerpo: { clave: CLAVE_INSTALACION } });
ok(ins.s === 200 && ins.j.invitacion, "instalar con clave correcta da invitación de administración");
const admin = await cuentaPorInvitacion(ins.j.invitacion, "coord.eje2", "Coordinación", "contrasena-admin-larga");
ok(admin.c && admin.c.s === 200 && admin.ficha, "primera cuenta creada y con sesión");
ok((await api("/api/estado")).j.instalado === true, "estado: instalado");
ok((await api("/api/instalar", { cuerpo: { clave: CLAVE_INSTALACION } })).s === 409, "no se puede instalar dos veces");

console.log("Ingreso");
const e1 = await entrar("coord.eje2", "contrasena-admin-larga");
ok(e1.s === 200 && e1.j.ficha, "entra solo con usuario y contraseña");
ok((await entrar("coord.eje2", "otra-contrasena")).s === 401, "contraseña mala se rechaza");
const act = await api("/api/codigo/activar", { cuerpo: {}, ficha: admin.ficha });
ok((await api("/api/codigo/activar", { cuerpo: { secreto: act.j.secreto, codigo: "000000" }, ficha: admin.ficha })).s === 401, "activar app de códigos con código malo se rechaza");
ok((await api("/api/codigo/activar", { cuerpo: { secreto: act.j.secreto, codigo: await totp(act.j.secreto) }, ficha: admin.ficha })).s === 200, "activa la app de códigos (opcional)");
const sinCod = await entrar("coord.eje2", "contrasena-admin-larga");
ok(sinCod.s === 200 && sinCod.j.requiere_codigo && !sinCod.j.ficha, "con app activada, pide el código");
ok((await entrar("coord.eje2", "contrasena-admin-larga", act.j.secreto)).j.ficha, "entra con contraseña y código");
const salA = (await api("/api/sal", { cuerpo: { usuario: "coord.eje2" } })).j;
ok((await api("/api/codigo/quitar", { cuerpo: { derivada_actual: await derivar("contrasena-admin-larga", salA.sal) }, ficha: admin.ficha })).s === 200, "quita la app de códigos con su contraseña");
ok((await entrar("coord.eje2", "contrasena-admin-larga")).j.ficha, "vuelve a entrar sin código");
const s1 = await api("/api/sal", { cuerpo: { usuario: "nadie" } }), s2 = await api("/api/sal", { cuerpo: { usuario: "nadie" } });
ok(s1.j.sal === s2.j.sal && /^[0-9a-f]{32}$/.test(s1.j.sal), "usuario inexistente recibe sal falsa estable");
ok((await api("/api/puntos")).s === 401, "sin sesión no se ven los puntos");

console.log("Invitaciones y roles");
const invE = await api("/api/invitaciones", { cuerpo: { tipo: "alta", rol: "editor" }, ficha: admin.ficha });
const ed = await cuentaPorInvitacion(invE.j.invitacion, "edit.uno", "Editor uno", "contrasena-editor-1");
ok(ed.ficha, "cuenta de edición creada por invitación");
ok((await cuentaPorInvitacion(invE.j.invitacion, "otro", "Otro", "x".repeat(12))).a.s === 410, "una invitación usada no sirve dos veces");
const cg = await api("/api/personas/crear", { cuerpo: { usuario: "comision.ejes", alias: "Comisión", rol: "lector", sal: "ab".repeat(16), derivada: await derivar("clave-compartida-1", "ab".repeat(16)) }, ficha: admin.ficha });
ok(cg.s === 200, "administración crea una cuenta directamente");
ok((await entrar("comision.ejes", "clave-compartida-1")).j.ficha, "la cuenta creada entra con usuario y contraseña");
const invL = await api("/api/invitaciones", { cuerpo: { rol: "lector" }, ficha: admin.ficha });
const lec = await cuentaPorInvitacion(invL.j.invitacion, "lect.uno", "Lector uno", "contrasena-lector-1");
ok(lec.ficha, "cuenta de lectura creada");
ok((await api("/api/invitaciones", { cuerpo: { rol: "admin" }, ficha: ed.ficha })).s === 403, "edición no puede invitar");
const yoL = (await api("/api/yo", { ficha: lec.ficha })).j;
ok((await api("/api/personas/editar", { cuerpo: { id: yoL.id, rol: "admin" }, ficha: lec.ficha })).s === 403, "lectura no puede subirse el rol");
ok((await api("/api/personas/editar", { cuerpo: { id: yoL.id, alias: "Lectora" }, ficha: lec.ficha })).s === 200, "cada quien cambia su alias");
const pl = (await api("/api/personas", { ficha: lec.ficha })).j;
ok(pl.length === 4 && pl.every((p) => p.usuario === undefined), "lectura ve alias y rol, no usuarios");

console.log("Puntos, compromisos y evidencia");
const pts = (await api("/api/puntos", { ficha: lec.ficha })).j;
ok(pts.length === 22 && pts.every((p) => p.resumen === ""), "22 puntos sin análisis precargado");
ok((await api("/api/puntos/editar", { cuerpo: { id: "2.9", cambios: { estado: "en_mesa" } }, ficha: lec.ficha })).s === 403, "lectura no edita puntos");
ok((await api("/api/puntos/editar", { cuerpo: { id: "2.9", cambios: { estado: "inventado" } }, ficha: ed.ficha })).s === 400, "valores fuera de lista se rechazan");
const p9 = await api("/api/puntos/editar", { cuerpo: { id: "2.9", cambios: { estado: "en_mesa", clasificacion: "insuficiente", responsable: "Comisión agua" } }, ficha: ed.ficha });
ok(p9.s === 200 && p9.j.estado === "en_mesa", "edición actualiza un punto");
ok((await api("/api/puntos/importar", { cuerpo: [{ id: "2.4", clasificacion: "parcial", resumen: "Privado" }], ficha: admin.ficha })).j.actualizados === 1, "administración importa resúmenes");
const comp = await api("/api/compromisos", { cuerpo: { punto_id: "2.9", descripcion: "Publicar análisis del agua", fecha_limite: "2026-12-20" }, ficha: ed.ficha });
ok(comp.s === 200 && comp.j.estado === "pendiente", "compromiso registrado");
ok((await api("/api/compromisos/editar", { cuerpo: { id: comp.j.id, cambios: { estado: "cumplido" } }, ficha: ed.ficha })).s === 400, "no se marca cumplido sin evidencia");

console.log("Archivos");
const pdf = new TextEncoder().encode("%PDF-1.4\n% prueba\n");
ok((await api("/api/archivos?eje=2&punto=2.9&tipo=evidencia&uso=interno&nombre=x.pdf", { crudo: pdf, ficha: lec.ficha })).s === 403, "lectura no sube archivos");
ok((await api("/api/archivos?eje=2&nombre=virus.exe", { crudo: pdf, ficha: ed.ficha })).s === 415, "tipos no admitidos se rechazan");
const sub = await api("/api/archivos?eje=2&punto=2.9&tipo=evidencia&uso=interno&nombre=" + encodeURIComponent("Análisis agua.pdf"), { crudo: pdf, ficha: ed.ficha, tipo: "application/pdf" });
ok(sub.s === 200 && sub.j.id, "edición sube un PDF");
ok((await api("/api/archivos/editar", { cuerpo: { id: sub.j.id, resumen: "Resumen de prueba" }, ficha: lec.ficha })).s === 403, "lectura no edita el resumen");
ok((await api("/api/archivos/editar", { cuerpo: { id: sub.j.id, resumen: "Resumen de prueba" }, ficha: ed.ficha })).s === 200, "edición guarda el resumen");
ok((await api("/api/archivos/editar", { cuerpo: { id: "noexiste", resumen: "x" }, ficha: ed.ficha })).s === 404, "resumen de archivo inexistente da 404");
const todo = await api("/api/todo", { ficha: lec.ficha });
ok(todo.s === 200 && Array.isArray(todo.j.puntos) && Array.isArray(todo.j.archivos) && Array.isArray(todo.j.perfiles) && Array.isArray(todo.j.compromisos) && Array.isArray(todo.j.notas), "/api/todo trae todo en una respuesta");
ok(todo.j.archivos.some((a) => a.id === sub.j.id), "/api/todo incluye el archivo recién subido");
ok((await api("/api/todo")).s === 401, "/api/todo exige sesión");
const lis = await api("/api/archivos?punto=2.9", { ficha: lec.ficha });
ok(lis.s === 200 && lis.j.some((a) => a.id === sub.j.id && a.resumen === "Resumen de prueba"), "la lista trae el resumen");
const cum = await api("/api/compromisos/editar", { cuerpo: { id: comp.j.id, cambios: { estado: "cumplido", evidencia_archivo: sub.j.id } }, ficha: ed.ficha });
ok(cum.s === 200 && cum.j.estado === "cumplido", "cumplido con evidencia");
const enl = await api("/api/archivos/enlace?id=" + sub.j.id, { ficha: lec.ficha });
ok(enl.s === 200 && enl.j.url.includes("/descarga/"), "lectura obtiene enlace firmado");
const des = await fetch(enl.j.url.replace(/^https?:\/\/[^/]+/, BASE));
const txt = await des.text();
ok(des.status === 200 && txt.startsWith("%PDF") && /attachment/.test(des.headers.get("content-disposition")), "el enlace descarga el archivo");
ok((await fetch(enl.j.url.replace(/^https?:\/\/[^/]+/, BASE).replace(/f=[0-9a-f]{4}/, "f=0000"))).status === 403, "enlace alterado no sirve");
ok((await fetch(BASE + "/descarga/" + sub.j.id + "?e=1&f=abc")).status === 410, "enlace caducado no sirve");
ok((await api("/api/archivos/borrar", { cuerpo: { id: sub.j.id }, ficha: admin.ficha })).s === 409, "no se borra un archivo que es evidencia");

console.log("Anotaciones, mesas e historial");
const n = await api("/api/notas", { cuerpo: { punto_id: "2.9", tipo: "tarea", texto: "<img src=x onerror=alert(1)>" }, ficha: lec.ficha });
ok(n.s === 200 && n.j.texto.includes("<img"), "lectura anota (el texto se guarda tal cual; la página lo escapa)");
ok((await api("/api/notas/borrar", { cuerpo: { id: n.j.id }, ficha: ed.ficha })).s === 403, "nadie borra notas ajenas salvo administración");
ok((await api("/api/notas/editar", { cuerpo: { id: n.j.id, resuelta: true }, ficha: lec.ficha })).s === 200, "la autora resuelve su tarea");
ok((await api("/api/mesas", { cuerpo: { fecha: "2026-12-05", eje: 2, puntos: ["2.9", "2.4", "x;drop"], resumen: "r" }, ficha: ed.ficha })).j.puntos.length === 2, "sesión de mesa con puntos válidos");
const h = (await api("/api/historial?registros=2.9," + comp.j.id, { ficha: lec.ficha })).j;
ok(h.some((x) => x.campo === "estado" && x.despues === "en_mesa") && h.some((x) => x.campo === "evidencia_archivo"), "historial registra cambios de punto y compromiso");

console.log("Restablecer y desactivar");
const yoE = (await api("/api/yo", { ficha: ed.ficha })).j;
const rst = await api("/api/invitaciones", { cuerpo: { tipo: "restablecer", persona: yoE.id }, ficha: admin.ficha });
const vi = await api("/api/invitacion?t=" + rst.j.invitacion);
ok(vi.j.tipo === "restablecer" && vi.j.usuario === "edit.uno", "enlace de restablecer identifica la cuenta");
const salN = hex(wc.getRandomValues(new Uint8Array(16)));
const cf = await api("/api/invitacion/aceptar", { cuerpo: { t: rst.j.invitacion, sal: salN, derivada: await derivar("nueva-contrasena-ed", salN) } });
ok(cf.s === 200 && cf.j.ficha, "restablecer deja la contraseña nueva y abre sesión");
ok((await api("/api/yo", { ficha: ed.ficha })).s === 401, "las sesiones anteriores se cierran al restablecer");
ok((await entrar("edit.uno", "nueva-contrasena-ed")).j.ficha, "entra con la contraseña nueva");
ok((await api("/api/personas/editar", { cuerpo: { id: yoL.id, activa: false }, ficha: admin.ficha })).s === 200, "administración desactiva una cuenta");
ok((await api("/api/puntos", { ficha: lec.ficha })).s === 401, "la cuenta desactivada pierde su sesión");
const yoA = (await api("/api/yo", { ficha: admin.ficha })).j;
ok((await api("/api/personas/editar", { cuerpo: { id: yoA.id, rol: "lector" }, ficha: admin.ficha })).s === 400, "administración no puede quitarse su propio rol");

console.log("CORS");
const o = await fetch(BASE + "/api/estado", { headers: { Origin: "https://otro-sitio.com" } });
ok(!o.headers.get("access-control-allow-origin"), "otro sitio no recibe permiso de CORS");

console.log(`\n${total - fallos}/${total} pruebas pasaron.`);
process.exit(fallos ? 1 : 0);

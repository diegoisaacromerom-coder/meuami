// Capa de datos. Dos implementaciones con la misma interfaz:
//  - Servidor (producción): el Worker de Cloudflare indicado en CONFIG.SERVIDOR.
//  - Demostración: todo en este navegador, sin servidor (solo para probar).
(function () {
  const C = window.CONFIG;
  const SIN_SERVIDOR = !C.SERVIDOR;
  const DEMO = SIN_SERVIDOR && C.PERMITIR_DEMO !== false;
  const VUELTAS = 310000;
  const CLAVE_FICHA = "seguimiento_ficha";

  const guardarLocal = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
  const leerLocal = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const salNueva = () => hex(crypto.getRandomValues(new Uint8Array(16)));

  // Estira la contraseña aquí, en el navegador. Al servidor solo viaja el resultado.
  async function derivar(clave, sal, vueltas) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
    const s = Uint8Array.from(sal.match(/../g).map((h) => parseInt(h, 16)));
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: s, iterations: vueltas || VUELTAS, hash: "SHA-256" }, base, 256));
  }

  // ------------------------------------------------------------------ Servidor
  function crearServidor() {
    const BASE = C.SERVIDOR.replace(/\/+$/, "");
    let ficha = null, expira = null;
    try { const g = JSON.parse(leerLocal(CLAVE_FICHA) || "null"); if (g && new Date(g.expira) > new Date()) { ficha = g.ficha; expira = g.expira; } } catch (e) { /* nada */ }
    const oyentes = [];
    // Caché de lecturas: el tablero y las fichas se sirven al instante desde memoria y se
    // actualizan en segundo plano. Cualquier cambio propio la vacía.
    const FRESCO = 30e3, VALIDO = 10 * 60e3;
    let cache = null, cacheT = 0, enVuelo = null, sinTodo = false, gen = 0;
    const histCache = new Map();
    const oyentesDatos = [];
    const olvidar = () => { gen++; cache = null; cacheT = 0; enVuelo = null; histCache.clear(); };
    const fijarFicha = (f, e) => {
      olvidar();
      ficha = f; expira = e;
      guardarLocal(CLAVE_FICHA, f ? JSON.stringify({ ficha: f, expira: e }) : null);
      oyentes.forEach((cb) => cb(f ? { ficha: f } : null));
    };

    async function api(ruta, opciones = {}) {
      const h = {};
      if (ficha) h["X-Sesion"] = ficha;
      let body;
      if (opciones.archivo) { body = opciones.archivo; h["Content-Type"] = opciones.archivo.type || "application/octet-stream"; }
      else if (opciones.cuerpo !== undefined) { body = JSON.stringify(opciones.cuerpo); h["Content-Type"] = "application/json"; }
      let r;
      try { r = await fetch(BASE + ruta, { method: body !== undefined ? "POST" : "GET", headers: h, body }); }
      catch (e) { throw new Error("No hay conexión con el servidor. Revisa tu internet e intenta de nuevo."); }
      let j = null; try { j = await r.json(); } catch (e) { /* vacío */ }
      if (r.status === 401 && ficha && !/ingreso|instalar|invitacion/.test(ruta)) fijarFicha(null, null);
      if (!r.ok) { const e = new Error((j && j.error) || "El servidor respondió con un error (" + r.status + ")."); e.status = r.status; throw e; }
      if (body !== undefined && !/^\/api\/(sal|ingreso|salir)\b/.test(ruta)) olvidar();
      return j;
    }

    async function pedirTodo() {
      if (!sinTodo) {
        try { return await api("/api/todo"); }
        catch (e) { if (e.status !== 404) throw e; sinTodo = true; }
      }
      const [perfiles, puntos, compromisos, notas, archivos] = await Promise.all(
        ["/api/personas", "/api/puntos", "/api/compromisos", "/api/notas", "/api/archivos"].map((r) => api(r)));
      return { perfiles, puntos, compromisos, notas, archivos };
    }
    function refrescar() {
      if (!enVuelo) {
        const antes = cache, mia = gen;
        const p = pedirTodo().then((t) => {
          // Si hubo un cambio propio mientras tanto, esta respuesta ya es vieja: no se guarda.
          if (mia === gen) { cache = t; cacheT = Date.now(); }
          if (enVuelo === p) enVuelo = null;
          return { t, cambio: mia === gen && !!antes && JSON.stringify(antes) !== JSON.stringify(t) };
        }, (e) => { if (enVuelo === p) enVuelo = null; throw e; });
        enVuelo = p;
      }
      return enVuelo;
    }
    async function todo() {
      const edad = Date.now() - cacheT;
      if (cache && edad < VALIDO) {
        if (edad > FRESCO) refrescar().then((r) => { if (r.cambio) oyentesDatos.forEach((cb) => cb()); }).catch(() => {});
        return cache;
      }
      return (await refrescar()).t;
    }
    const de = (lista, campo, valor) => (valor ? lista.filter((x) => x[campo] === valor) : lista.slice());

    return {
      demo: false,
      async estado() { return api("/api/estado"); },
      async sesion() { return ficha && new Date(expira) > new Date() ? { ficha } : null; },
      alCambiarSesion(cb) { oyentes.push(cb); },
      async entrar(usuario, clave, codigo) {
        usuario = usuario.trim().toLowerCase();
        const s = await api("/api/sal", { cuerpo: { usuario } });
        const r = await api("/api/ingreso", { cuerpo: { usuario, derivada: await derivar(clave, s.sal, s.vueltas), codigo: codigo || "" } });
        if (r.ficha) fijarFicha(r.ficha, r.expira);
        return r;
      },
      async salir() { try { await api("/api/salir", { cuerpo: {} }); } catch (e) { /* igual se cierra */ } fijarFicha(null, null); },
      async instalar(clave) { return (await api("/api/instalar", { cuerpo: { clave } })).invitacion; },
      async verInvitacion(t) { return api("/api/invitacion?t=" + encodeURIComponent(t)); },
      async aceptarInvitacion(t, { usuario, alias, clave }) {
        const sal = salNueva();
        const r = await api("/api/invitacion/aceptar", { cuerpo: { t, usuario: (usuario || "").trim().toLowerCase(), alias, sal, derivada: await derivar(clave, sal) } });
        if (r.ficha) fijarFicha(r.ficha, r.expira);
        return r;
      },
      async activarCodigo(secreto, codigo) { return api("/api/codigo/activar", { cuerpo: secreto ? { secreto, codigo } : {} }); },
      async quitarCodigo(clave) {
        const yo = await this.yo();
        const s = await api("/api/sal", { cuerpo: { usuario: yo.usuario } });
        return api("/api/codigo/quitar", { cuerpo: { derivada_actual: await derivar(clave, s.sal, s.vueltas) } });
      },
      async cambiarClave(actual, nueva, codigo) {
        const yo = await this.yo();
        const s = await api("/api/sal", { cuerpo: { usuario: yo.usuario } });
        const sal = salNueva();
        return api("/api/clave", { cuerpo: { derivada_actual: await derivar(actual, s.sal, s.vueltas), codigo, sal, derivada: await derivar(nueva, sal) } });
      },
      async yo() { return ficha ? api("/api/yo") : null; },
      async perfiles() { return (await todo()).perfiles.slice(); },
      async editarPerfil(id, cambios) { return api("/api/personas/editar", { cuerpo: { id, ...cambios } }); },
      async crearInvitacion(datos) { return api("/api/invitaciones", { cuerpo: datos }); },
      async crearCuenta({ usuario, alias, rol, clave }) {
        const sal = salNueva();
        return api("/api/personas/crear", { cuerpo: { usuario: (usuario || "").trim().toLowerCase(), alias, rol, sal, derivada: await derivar(clave, sal) } });
      },

      async puntos() { return (await todo()).puntos.slice(); },
      async editarPunto(id, cambios) { return api("/api/puntos/editar", { cuerpo: { id, cambios } }); },
      async importarPuntos(lista) { return api("/api/puntos/importar", { cuerpo: lista }); },

      async compromisos(puntoId) { return de((await todo()).compromisos, "punto_id", puntoId); },
      async crearCompromiso(c) { return api("/api/compromisos", { cuerpo: c }); },
      async editarCompromiso(id, cambios) { return api("/api/compromisos/editar", { cuerpo: { id, cambios } }); },

      async archivos(filtro = {}) { return de((await todo()).archivos, "punto_id", filtro.punto_id); },
      async subirArchivo(archivo, meta) {
        const q = new URLSearchParams({ eje: meta.eje, punto: meta.punto_id || "", tipo: meta.tipo, uso: meta.uso, nombre: archivo.name });
        return api("/api/archivos?" + q, { archivo });
      },
      async enlaceArchivo(id) { return (await api("/api/archivos/enlace?id=" + encodeURIComponent(id))).url; },
      async editarArchivo(id, cambios) { return api("/api/archivos/editar", { cuerpo: { id, ...cambios } }); },
      async borrarArchivo(id) { return api("/api/archivos/borrar", { cuerpo: { id } }); },

      async notas(puntoId) { return de((await todo()).notas, "punto_id", puntoId); },
      async crearNota(n) { return api("/api/notas", { cuerpo: n }); },
      async editarNota(id, cambios) { return api("/api/notas/editar", { cuerpo: { id, ...cambios } }); },
      async borrarNota(id) { return api("/api/notas/borrar", { cuerpo: { id } }); },

      async sesiones() { return api("/api/mesas"); },
      async crearSesion(s) { return api("/api/mesas", { cuerpo: s }); },

      async historialDe(registros) {
        if (!registros.length) return [];
        const k = registros.join(","), g = histCache.get(k);
        if (g && Date.now() - g.t < FRESCO) return g.v;
        const v = await api("/api/historial?registros=" + registros.map(encodeURIComponent).join(","));
        histCache.set(k, { v, t: Date.now() });
        return v;
      },
      alCambiarDatos(cb) { oyentesDatos.push(cb); },
      precargar() { if (ficha) todo().catch(() => {}); },
    };
  }

  // ------------------------------------------------------------ Demostración
  function crearDemo() {
    const CLAVE = "micrositio_demo_v2";
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
    const ahora = () => new Date().toISOString();
    const YO = { id: "demo-admin", usuario: "demostracion", alias: "Demostración", rol: "admin" };
    const blobs = {};

    function cargar() {
      try { const s = JSON.parse(leerLocal(CLAVE) || "null"); if (s && s.puntos) return s; } catch (e) { /* nada */ }
      const hoy = new Date();
      const dia = (n) => new Date(hoy.getTime() + n * 864e5).toISOString().slice(0, 10);
      return {
        sesion: null,
        perfiles: [{ ...YO, activa: 1 }, { id: "demo-2", usuario: "integrante2", alias: "Integrante 2", rol: "editor", activa: 1 }, { id: "demo-3", usuario: "integrante3", alias: "Integrante 3", rol: "lector", activa: 1 }],
        puntos: JSON.parse(JSON.stringify(window.SEMILLA_PUNTOS)),
        compromisos: [
          { id: uid(), punto_id: "2.9", descripcion: "Ejemplo: publicar los resultados de los análisis del agua", responsable_institucional: "Coordinación de Recursos Materiales", fecha_limite: dia(-2), evidencia_requerida: "Resultados publicados", estado: "pendiente", evidencia_archivo: null, actualizado: ahora() },
          { id: uid(), punto_id: "2.4", descripcion: "Ejemplo: entregar contratos de víveres en versión pública", responsable_institucional: "Secretaría de Unidad", fecha_limite: dia(5), evidencia_requerida: "Contratos en PDF", estado: "pendiente", evidencia_archivo: null, actualizado: ahora() },
          { id: uid(), punto_id: "3.1", descripcion: "Ejemplo: publicar la constancia de seguridad estructural con su fecha", responsable_institucional: "Secretaría de Unidad", fecha_limite: dia(14), evidencia_requerida: "Constancia y memoria", estado: "pendiente", evidencia_archivo: null, actualizado: ahora() },
        ],
        archivos: [],
        notas: [{ id: uid(), punto_id: "2.4", autor: "demo-2", tipo: "pregunta", texto: "Ejemplo de anotación: ¿ya llegó la respuesta a la solicitud de documentos?", resuelta: false, creado: ahora() }],
        sesiones: [],
        historial: [],
      };
    }
    let db = cargar();
    const guardar = () => guardarLocal(CLAVE, JSON.stringify(db));
    const oyentes = [];
    const log = (tabla, registro, antes, despues) => {
      for (const k of Object.keys(despues)) {
        if (k === "actualizado" || k === "actualizado_por") continue;
        if (String(antes[k] ?? "") !== String(despues[k] ?? "")) db.historial.unshift({ id: uid(), tabla, registro, campo: k, antes: antes[k] ?? null, despues: despues[k] ?? null, autor: YO.id, creado: ahora() });
      }
    };
    const editar = (tabla, id, cambios, conHistorial) => {
      const x = db[tabla].find((r) => r.id === id); if (!x) throw new Error("No encontrado");
      const antes = { ...x };
      Object.assign(x, cambios, { actualizado: ahora() });
      if (conHistorial) log(tabla, id, antes, x);
      guardar(); return { ...x };
    };

    return {
      demo: true,
      async estado() { return { instalado: true }; },
      async sesion() { return db.sesion; },
      alCambiarSesion(cb) { oyentes.push(cb); },
      async entrar() { db.sesion = { ficha: "demo" }; guardar(); oyentes.forEach((f) => f(db.sesion)); return db.sesion; },
      async salir() { db.sesion = null; guardar(); oyentes.forEach((f) => f(null)); },
      async instalar() { throw new Error("En modo demostración no hay instalación."); },
      async verInvitacion() { throw new Error("En modo demostración los enlaces de invitación no funcionan."); },
      async aceptarInvitacion() { throw new Error("En modo demostración los enlaces de invitación no funcionan."); },
      async activarCodigo() { throw new Error("En modo demostración no hay app de códigos."); },
      async quitarCodigo() { return true; },
      async cambiarClave() { return true; },
      async yo() { return db.sesion ? { ...YO, alias: db.perfiles[0].alias } : null; },
      async perfiles() { return db.perfiles.map((p) => ({ ...p })); },
      async editarPerfil(id, cambios) { const p = db.perfiles.find((x) => x.id === id); Object.assign(p, cambios); guardar(); return { ...p }; },
      async crearInvitacion() { return { invitacion: "0".repeat(48), expira: new Date(Date.now() + 72 * 3600e3).toISOString() }; },
      async crearCuenta({ usuario, alias, rol }) {
        db.perfiles.push({ id: uid(), usuario, alias, rol, activa: 1 }); guardar();
        return { ok: true, usuario };
      },

      async puntos() { return db.puntos.map((p) => ({ ...p })).sort((a, b) => a.eje - b.eje || a.orden - b.orden); },
      async editarPunto(id, cambios) { return editar("puntos", id, { ...cambios, actualizado_por: YO.id }, true); },
      async importarPuntos(lista) { let n = 0; for (const x of lista) { const p = db.puntos.find((y) => y.id === x.id); if (p) { Object.assign(p, x); n++; } } guardar(); return { actualizados: n }; },

      async compromisos(puntoId) {
        return db.compromisos.filter((c) => !puntoId || c.punto_id === puntoId).map((c) => ({ ...c }))
          .sort((a, b) => (a.fecha_limite || "9999").localeCompare(b.fecha_limite || "9999"));
      },
      async crearCompromiso(c) { const n = { id: uid(), estado: "pendiente", evidencia_archivo: null, actualizado: ahora(), ...c }; db.compromisos.push(n); guardar(); return n; },
      async editarCompromiso(id, cambios) {
        const fin = { ...db.compromisos.find((c) => c.id === id), ...cambios };
        if (fin.estado === "cumplido" && !fin.evidencia_archivo) throw new Error("Nada se marca como cumplido sin un archivo de evidencia.");
        return editar("compromisos", id, cambios, true);
      },

      async archivos(filtro = {}) { return db.archivos.filter((a) => !filtro.punto_id || a.punto_id === filtro.punto_id).map((a) => ({ ...a })); },
      async subirArchivo(archivo, meta) {
        const n = { id: uid(), ...meta, nombre: archivo.name, tamano: archivo.size, subido_por: YO.id, creado: ahora() };
        blobs[n.id] = URL.createObjectURL(archivo);
        db.archivos.unshift(n); guardar(); return n;
      },
      async enlaceArchivo(id) {
        if (blobs[id]) return blobs[id];
        throw new Error("En modo demostración, los archivos solo se conservan mientras la página está abierta.");
      },
      async editarArchivo(id, cambios) { return editar("archivos", id, cambios, false); },
      async borrarArchivo(id) { db.archivos = db.archivos.filter((a) => a.id !== id); guardar(); },

      async notas(puntoId) { return db.notas.filter((n) => !puntoId || n.punto_id === puntoId).map((n) => ({ ...n })).sort((a, b) => b.creado.localeCompare(a.creado)); },
      async crearNota(n) { const x = { id: uid(), autor: YO.id, resuelta: false, creado: ahora(), ...n }; db.notas.push(x); guardar(); return x; },
      async editarNota(id, cambios) { return editar("notas", id, cambios, false); },
      async borrarNota(id) { db.notas = db.notas.filter((n) => n.id !== id); guardar(); },

      async sesiones() { return db.sesiones.map((s) => ({ ...s })).sort((a, b) => b.fecha.localeCompare(a.fecha)); },
      async crearSesion(s) { const x = { id: uid(), autor: YO.id, creado: ahora(), ...s }; db.sesiones.push(x); guardar(); return x; },

      async historialDe(registros) { return db.historial.filter((h) => registros.includes(h.registro)); },
      reiniciar() { guardarLocal(CLAVE, null); location.reload(); },
    };
  }

  window.Datos = SIN_SERVIDOR ? (DEMO ? crearDemo() : { sinServidor: true }) : crearServidor();
})();

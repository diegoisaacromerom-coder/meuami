// Capa de datos. Dos implementaciones con la misma interfaz:
//  - Supabase (producción): sesión real, base de datos y almacenamiento privado.
//  - Demostración: todo en localStorage de este navegador, sin contraseña real.
(function () {
  const C = window.CONFIG;
  const SIN_SERVIDOR = !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY;
  const DEMO = SIN_SERVIDOR && C.PERMITIR_DEMO !== false;

  // ------------------------------------------------------------------ Supabase
  function crearSupabase() {
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    const ok = ({ data, error }) => { if (error) throw new Error(traducir(error.message)); return data; };

    return {
      demo: false,
      async sesion() { return ok(await sb.auth.getSession()).session; },
      alCambiarSesion(cb) { sb.auth.onAuthStateChange((e, s) => cb(s, e)); },
      async entrar(correo, clave) { return ok(await sb.auth.signInWithPassword({ email: correo, password: clave })); },
      async salir() { await sb.auth.signOut(); },
      async recuperar(correo) {
        return ok(await sb.auth.resetPasswordForEmail(correo, { redirectTo: location.origin + location.pathname + "?clave=nueva" }));
      },
      async cambiarClave(clave) { return ok(await sb.auth.updateUser({ password: clave })); },

      // Verificación en dos pasos (TOTP)
      async nivelMfa() { return ok(await sb.auth.mfa.getAuthenticatorAssuranceLevel()); },
      async factores() { return ok(await sb.auth.mfa.listFactors()).totp || []; },
      async inscribirMfa() { return ok(await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Autenticador" })); },
      async verificarMfa(factorId, codigo) { return ok(await sb.auth.mfa.challengeAndVerify({ factorId, code: codigo })); },
      async quitarMfa(factorId) { return ok(await sb.auth.mfa.unenroll({ factorId })); },

      async yo() {
        const s = await this.sesion(); if (!s) return null;
        const d = ok(await sb.from("perfiles").select("*").eq("id", s.user.id).maybeSingle());
        return d ? { ...d, correo: s.user.email } : null;
      },
      async perfiles() { return ok(await sb.from("perfiles").select("*").order("alias")); },
      async editarPerfil(id, cambios) { return ok(await sb.from("perfiles").update(cambios).eq("id", id).select().single()); },

      async puntos() { return ok(await sb.from("puntos").select("*").order("eje").order("orden")); },
      async editarPunto(id, cambios) { return ok(await sb.from("puntos").update(cambios).eq("id", id).select().single()); },

      async compromisos(puntoId) {
        let q = sb.from("compromisos").select("*").order("fecha_limite", { ascending: true, nullsFirst: false });
        if (puntoId) q = q.eq("punto_id", puntoId);
        return ok(await q);
      },
      async crearCompromiso(c) { return ok(await sb.from("compromisos").insert(c).select().single()); },
      async editarCompromiso(id, cambios) { return ok(await sb.from("compromisos").update(cambios).eq("id", id).select().single()); },

      async archivos(filtro = {}) {
        let q = sb.from("archivos").select("*").order("creado", { ascending: false });
        if (filtro.punto_id) q = q.eq("punto_id", filtro.punto_id);
        return ok(await q);
      },
      async subirArchivo(archivo, meta) {
        const yo = await this.yo();
        const ruta = `${meta.eje}/${meta.punto_id || "general"}/${Date.now()}_${nombreSeguro(archivo.name)}`;
        ok(await sb.storage.from("documentos").upload(ruta, archivo, { contentType: archivo.type || "application/octet-stream", upsert: false }));
        return ok(await sb.from("archivos").insert({ ...meta, nombre: archivo.name, ruta, tamano: archivo.size, subido_por: yo.id }).select().single());
      },
      async enlaceArchivo(ruta) {
        return ok(await sb.storage.from("documentos").createSignedUrl(ruta, 60 * (C.MINUTOS_ENLACE || 5), { download: true })).signedUrl;
      },
      async editarArchivo(id, cambios) { return ok(await sb.from("archivos").update(cambios).eq("id", id).select().single()); },

      async notas(puntoId) {
        let q = sb.from("notas").select("*").order("creado", { ascending: false });
        if (puntoId) q = q.eq("punto_id", puntoId);
        return ok(await q);
      },
      async crearNota(n) { return ok(await sb.from("notas").insert(n).select().single()); },
      async editarNota(id, cambios) { return ok(await sb.from("notas").update(cambios).eq("id", id).select().single()); },
      async borrarNota(id) { return ok(await sb.from("notas").delete().eq("id", id)); },

      async sesiones() { return ok(await sb.from("sesiones").select("*").order("fecha", { ascending: false })); },
      async crearSesion(s) {
        const yo = await this.yo();
        return ok(await sb.from("sesiones").insert({ ...s, autor: yo.id }).select().single());
      },

      async historial(registro) {
        return ok(await sb.from("historial").select("*").eq("registro", registro).order("creado", { ascending: false }).limit(100));
      },
      async historialDe(registros) {
        if (!registros.length) return [];
        return ok(await sb.from("historial").select("*").in("registro", registros).order("creado", { ascending: false }).limit(200));
      },
    };
  }

  // ------------------------------------------------------------ Demostración
  function crearDemo() {
    const CLAVE = "micrositio_demo_v1";
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
    const ahora = () => new Date().toISOString();
    const YO = { id: "demo-admin", alias: "Demostración", rol: "admin", correo: "demo@ejemplo.org" };
    const blobs = {};

    function cargar() {
      try {
        const s = JSON.parse(localStorage.getItem(CLAVE) || "null");
        if (s && s.puntos) return s;
      } catch (e) { /* almacenamiento no disponible */ }
      const hoy = new Date();
      const dia = (n) => new Date(hoy.getTime() + n * 864e5).toISOString().slice(0, 10);
      return {
        sesion: null,
        perfiles: [YO, { id: "demo-2", alias: "Integrante 2", rol: "editor" }, { id: "demo-3", alias: "Integrante 3", rol: "lector" }],
        puntos: JSON.parse(JSON.stringify(window.SEMILLA_PUNTOS)),
        compromisos: [
          { id: uid(), punto_id: "2.9", descripcion: "Ejemplo: publicar los resultados de los análisis del agua", responsable_institucional: "Coordinación de Recursos Materiales", fecha_limite: dia(-2), evidencia_requerida: "Resultados en el micrositio", estado: "pendiente", evidencia_archivo: null, actualizado: ahora() },
          { id: uid(), punto_id: "2.4", descripcion: "Ejemplo: entregar contratos de víveres en versión pública", responsable_institucional: "Secretaría de Unidad", fecha_limite: dia(5), evidencia_requerida: "Contratos en PDF", estado: "pendiente", evidencia_archivo: null, actualizado: ahora() },
          { id: uid(), punto_id: "3.1", descripcion: "Ejemplo: publicar la constancia de seguridad estructural con su fecha", responsable_institucional: "Secretaría de Unidad", fecha_limite: dia(14), evidencia_requerida: "Constancia y memoria", estado: "pendiente", evidencia_archivo: null, actualizado: ahora() },
        ],
        archivos: [],
        notas: [
          { id: uid(), punto_id: "2.4", autor: "demo-2", tipo: "pregunta", texto: "Ejemplo de anotación: ¿ya llegó la respuesta a la solicitud de documentos?", resuelta: false, creado: ahora() },
        ],
        sesiones: [],
        historial: [],
      };
    }
    let db = cargar();
    const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(db)); } catch (e) { /* sin almacenamiento */ } };
    const oyentes = [];
    const log = (tabla, registro, antes, despues) => {
      for (const k of Object.keys(despues)) {
        if (k === "actualizado" || k === "actualizado_por") continue;
        if (String(antes[k] ?? "") !== String(despues[k] ?? "")) {
          db.historial.unshift({ id: uid(), tabla, registro, campo: k, antes: antes[k] ?? null, despues: despues[k] ?? null, autor: YO.id, creado: ahora() });
        }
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
      async sesion() { return db.sesion; },
      alCambiarSesion(cb) { oyentes.push(cb); },
      async entrar(correo) {
        db.sesion = { user: { id: YO.id, email: correo || YO.correo } }; guardar();
        oyentes.forEach((f) => f(db.sesion)); return db.sesion;
      },
      async salir() { db.sesion = null; guardar(); oyentes.forEach((f) => f(null)); },
      async recuperar() { return true; },
      async cambiarClave() { return true; },
      async nivelMfa() { return { currentLevel: "aal1", nextLevel: "aal1" }; },
      async factores() { return []; },
      async inscribirMfa() { throw new Error("La verificación en dos pasos solo funciona con el servidor configurado."); },
      async verificarMfa() { return true; },
      async quitarMfa() { return true; },

      async yo() { return db.sesion ? { ...YO, alias: db.perfiles[0].alias } : null; },
      async perfiles() { return db.perfiles.map((p) => ({ ...p })); },
      async editarPerfil(id, cambios) { const p = db.perfiles.find((x) => x.id === id); Object.assign(p, cambios); guardar(); return { ...p }; },

      async puntos() { return db.puntos.map((p) => ({ ...p })).sort((a, b) => a.eje - b.eje || a.orden - b.orden); },
      async editarPunto(id, cambios) { return editar("puntos", id, { ...cambios, actualizado_por: YO.id }, true); },

      async compromisos(puntoId) {
        return db.compromisos.filter((c) => !puntoId || c.punto_id === puntoId).map((c) => ({ ...c }))
          .sort((a, b) => (a.fecha_limite || "9999").localeCompare(b.fecha_limite || "9999"));
      },
      async crearCompromiso(c) { const n = { id: uid(), estado: "pendiente", evidencia_archivo: null, actualizado: ahora(), ...c }; db.compromisos.push(n); guardar(); return n; },
      async editarCompromiso(id, cambios) {
        const actual = db.compromisos.find((c) => c.id === id);
        const fin = { ...actual, ...cambios };
        if (fin.estado === "cumplido" && !fin.evidencia_archivo) throw new Error("Nada se marca como cumplido sin un archivo de evidencia.");
        return editar("compromisos", id, cambios, true);
      },

      async archivos(filtro = {}) {
        return db.archivos.filter((a) => !filtro.punto_id || a.punto_id === filtro.punto_id).map((a) => ({ ...a }));
      },
      async subirArchivo(archivo, meta) {
        const n = { id: uid(), ...meta, nombre: archivo.name, ruta: `${meta.eje}/${meta.punto_id || "general"}/${Date.now()}_${nombreSeguro(archivo.name)}`, tamano: archivo.size, subido_por: YO.id, creado: ahora() };
        blobs[n.ruta] = URL.createObjectURL(archivo);
        db.archivos.unshift(n); guardar(); return n;
      },
      async enlaceArchivo(ruta) {
        if (blobs[ruta]) return blobs[ruta];
        throw new Error("En modo demostración, los archivos solo se conservan mientras la página está abierta.");
      },
      async editarArchivo(id, cambios) { return editar("archivos", id, cambios, false); },

      async notas(puntoId) {
        return db.notas.filter((n) => !puntoId || n.punto_id === puntoId).map((n) => ({ ...n }))
          .sort((a, b) => b.creado.localeCompare(a.creado));
      },
      async crearNota(n) { const x = { id: uid(), autor: YO.id, resuelta: false, creado: ahora(), ...n }; db.notas.push(x); guardar(); return x; },
      async editarNota(id, cambios) { return editar("notas", id, cambios, false); },
      async borrarNota(id) { db.notas = db.notas.filter((n) => n.id !== id); guardar(); },

      async sesiones() { return db.sesiones.map((s) => ({ ...s })).sort((a, b) => b.fecha.localeCompare(a.fecha)); },
      async crearSesion(s) { const x = { id: uid(), autor: YO.id, creado: ahora(), ...s }; db.sesiones.push(x); guardar(); return x; },

      async historial(registro) { return db.historial.filter((h) => h.registro === registro); },
      async historialDe(registros) { return db.historial.filter((h) => registros.includes(h.registro)); },
      reiniciar() { localStorage.removeItem(CLAVE); location.reload(); },
    };
  }

  function nombreSeguro(n) {
    return n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-120);
  }

  function traducir(m) {
    const t = {
      "Invalid login credentials": "Correo o contraseña incorrectos.",
      "Email not confirmed": "Tu correo aún no está confirmado. Revisa la invitación que recibiste.",
      "Invalid TOTP code entered": "El código de verificación no es válido.",
      "new row violates row-level security policy": "Tu rol no permite hacer este cambio.",
    };
    for (const k in t) if (m && m.includes(k)) return t[k];
    if (m && m.includes("cumplido_con_evidencia")) return "Nada se marca como cumplido sin un archivo de evidencia.";
    return m || "Ocurrió un error.";
  }

  window.Datos = SIN_SERVIDOR ? (DEMO ? crearDemo() : { sinServidor: true }) : crearSupabase();
})();

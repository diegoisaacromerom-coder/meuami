// Micrositio de seguimiento de la mesa. Ejes 2 y 3.
(function () {
  const D = window.Datos;
  const C = window.CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const CLAS = { suficiente: "Suficiente", parcial: "Parcial", insuficiente: "Insuficiente", sin_respuesta: "Sin respuesta", sin_clasificar: "Sin clasificar" };
  const EST = { por_tratar: "Por tratar", en_mesa: "En mesa", tratado: "Tratado", en_seguimiento: "En seguimiento", cumplido: "Cumplido", incumplido: "Incumplido", en_pausa: "En pausa" };
  const CEST = { pendiente: "Pendiente", cumplido: "Cumplido", vencido: "Vencido", modificado: "Modificado" };
  const TARCH = { analisis: "Análisis", oficial: "Documento oficial", minuta: "Minuta", evidencia: "Evidencia", presentacion: "Presentación", otro: "Otro" };
  const USO = { interno: "Uso interno", publicable: "Publicable" };
  const TNOTA = { nota: "Nota", pregunta: "Pregunta", acuerdo: "Acuerdo", tarea: "Tarea" };
  const ROL = { admin: "Administración", editor: "Edición", lector: "Lectura" };

  const S = { yo: null, perfiles: {}, puntos: [] };
  const mem = {};
  const leerFiltro = () => { try { return sessionStorage.getItem("filtroEje") || "todos"; } catch (e) { return mem.f || "todos"; } };
  const guardarFiltro = (v) => { mem.f = v; try { sessionStorage.setItem("filtroEje", v); } catch (e) { /* sin almacenamiento */ } };
  // Confirmación en la propia página (los navegadores incrustados bloquean confirm()).
  function confirmar(boton, accion) {
    if (boton.dataset.armado) { accion(); return; }
    const txt = boton.textContent; boton.dataset.armado = "1"; boton.textContent = "¿Seguro? Pulsa de nuevo";
    setTimeout(() => { if (boton.isConnected) { delete boton.dataset.armado; boton.textContent = txt; } }, 4000);
  }
  const hoy = () => new Date().toISOString().slice(0, 10);
  const fecha = (f) => {
    if (!f) return "Sin fecha";
    const d = new Date(f.length === 10 ? f + "T12:00:00" : f);
    return d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
  };
  const fechaHora = (f) => new Date(f).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const alias = (id) => (S.perfiles[id] && S.perfiles[id].alias) || "Integrante";
  const puedeEditar = () => S.yo && (S.yo.rol === "admin" || S.yo.rol === "editor");
  const esAdmin = () => S.yo && S.yo.rol === "admin";
  const tam = (b) => (b == null ? "" : b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
  const opciones = (mapa, actual) => Object.entries(mapa).map(([k, v]) => `<option value="${k}"${k === actual ? " selected" : ""}>${esc(v)}</option>`).join("");
  const vencido = (c) => c.estado === "vencido" || (c.estado === "pendiente" && c.fecha_limite && c.fecha_limite < hoy());

  function aviso(msg, tipo = "ok") {
    const a = $("#aviso");
    a.textContent = msg; a.className = "aviso " + tipo; a.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(() => (a.hidden = true), 4200);
  }
  async function intentar(fn, ok) {
    try { const r = await fn(); if (ok) aviso(ok); return r; } catch (e) { aviso(e.message || String(e), "error"); return null; }
  }

  // --------------------------------------------------------------- Pantallas de acceso
  function pantallaAcceso(html) {
    $("#app").innerHTML = `<main class="acceso"><div class="acceso-caja">
      <p class="sobre">${esc(C.ORGANIZACION)}</p><h1>${esc(C.NOMBRE_SITIO)}</h1>${html}</div></main>
      <div id="aviso" class="aviso" hidden></div>`;
  }

  function vistaEntrar() {
    pantallaAcceso(`
      ${D.demo ? `<p class="nota-demo">Modo demostración: escribe cualquier correo y contraseña. Los datos solo se guardan en este navegador.</p>` : ""}
      <form id="f-entrar" class="form">
        <label>Correo<input type="email" name="correo" autocomplete="username" required></label>
        <label>Contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
        <button class="btn">Entrar</button>
      </form>
      <button class="enlace" id="olvide">Olvidé mi contraseña</button>
      <p class="pie-acceso">El acceso es solo por invitación. Si necesitas una cuenta, pídela a la administración del sitio.</p>`);
    $("#f-entrar").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const r = await intentar(() => D.entrar(f.get("correo"), f.get("clave")));
      if (r) iniciar();
    };
    $("#olvide").onclick = vistaRecuperar;
  }

  function vistaRecuperar() {
    pantallaAcceso(`
      <form id="f-rec" class="form">
        <label>Correo de tu cuenta<input type="email" name="correo" required></label>
        <button class="btn">Enviar enlace para cambiar contraseña</button>
      </form>
      <button class="enlace" id="volver">Volver</button>`);
    $("#f-rec").onsubmit = async (e) => {
      e.preventDefault();
      await intentar(() => D.recuperar(new FormData(e.target).get("correo")), "Si el correo existe, recibirás un enlace.");
    };
    $("#volver").onclick = vistaEntrar;
  }

  function vistaMfa(factorId) {
    pantallaAcceso(`
      <p>Tu cuenta tiene verificación en dos pasos. Escribe el código de 6 dígitos de tu aplicación de autenticación.</p>
      <form id="f-mfa" class="form">
        <label>Código<input name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
        <button class="btn">Verificar</button>
      </form>
      <button class="enlace" id="salir-mfa">Salir</button>`);
    $("#f-mfa").onsubmit = async (e) => {
      e.preventDefault();
      const r = await intentar(() => D.verificarMfa(factorId, new FormData(e.target).get("codigo")));
      if (r) iniciar();
    };
    $("#salir-mfa").onclick = async () => { await D.salir(); vistaEntrar(); };
  }

  // Primera entrada (invitación) o cambio de contraseña desde el enlace del correo.
  function vistaNuevaClave() {
    const bienvenida = /bienvenida=1/.test(location.search);
    pantallaAcceso(`
      <p>${bienvenida ? "Bienvenida al sitio. Antes de continuar, elige tu contraseña y el alias con el que te verán los demás." : "Escribe tu nueva contraseña."}</p>
      <form id="f-nueva" class="form">
        ${bienvenida ? `<label>Alias (no uses tu nombre completo)<input name="alias" maxlength="40" required></label>` : ""}
        <label>Contraseña (mínimo 10 caracteres)<input type="password" name="clave" minlength="10" autocomplete="new-password" required></label>
        <button class="btn">Guardar y entrar</button>
      </form>`);
    $("#f-nueva").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const r = await intentar(() => D.cambiarClave(f.get("clave")), "Contraseña guardada.");
      if (!r) return;
      if (f.get("alias")) { const yo = await D.yo().catch(() => null); if (yo) await intentar(() => D.editarPerfil(yo.id, { alias: f.get("alias").trim() })); }
      history.replaceState(null, "", location.pathname + "#/");
      iniciar();
    };
  }

  // --------------------------------------------------------------- Estructura principal
  function marco() {
    $("#app").innerHTML = `
      <header class="barra">
        <a class="marca" href="#/"><span class="marca-sobre">${esc(C.ORGANIZACION)}</span><span class="marca-titulo">${esc(C.NOMBRE_SITIO)}</span></a>
        <nav class="menu">
          <a href="#/" data-ruta="">Tablero</a><a href="#/calendario" data-ruta="calendario">Calendario</a>
          <a href="#/biblioteca" data-ruta="biblioteca">Biblioteca</a><a href="#/mesas" data-ruta="mesas">Mesas</a>
          <a href="#/perfil" data-ruta="perfil">${esc(S.yo.alias)} · ${esc(ROL[S.yo.rol])}</a>
          <button class="btn-sec" id="salir">Salir</button>
        </nav>
      </header>
      ${D.demo ? `<div class="franja-demo">Modo demostración: los datos se guardan solo en este navegador. <button class="enlace" id="reiniciar">Reiniciar datos de ejemplo</button></div>` : ""}
      <main id="vista" class="vista"></main>
      <div id="aviso" class="aviso" hidden></div>`;
    $("#salir").onclick = async () => { await D.salir(); location.hash = "#/"; vistaEntrar(); };
    if (D.demo) $("#reiniciar").onclick = () => D.reiniciar();
  }

  async function cargarBase() {
    const [perfiles, puntos] = await Promise.all([D.perfiles(), D.puntos()]);
    S.perfiles = Object.fromEntries(perfiles.map((p) => [p.id, p]));
    S.puntos = puntos;
  }

  async function enrutar() {
    if (!S.yo) return;
    const [ruta, arg] = location.hash.replace(/^#\/?/, "").split("/");
    $$(".menu a").forEach((a) => a.classList.toggle("activo", a.dataset.ruta === (ruta || "")));
    const v = $("#vista");
    v.innerHTML = `<p class="cargando">Cargando…</p>`;
    try {
      await cargarBase();
      if (ruta === "punto" && arg) await vistaPunto(decodeURIComponent(arg));
      else if (ruta === "calendario") await vistaCalendario();
      else if (ruta === "biblioteca") await vistaBiblioteca();
      else if (ruta === "mesas") await vistaMesas();
      else if (ruta === "perfil") await vistaPerfil();
      else await vistaTablero();
    } catch (e) {
      v.innerHTML = `<p class="error">No se pudo cargar: ${esc(e.message)}</p>`;
    }
    window.scrollTo(0, 0);
  }

  const chipClas = (c) => `<span class="chip c-${esc(c)}">${esc(CLAS[c] || c)}</span>`;
  const chipEst = (e) => `<span class="chip e-${esc(e)}">${esc(EST[e] || e)}</span>`;
  const chipComp = (c) => { const k = vencido(c) ? "vencido" : c.estado; return `<span class="chip k-${k}">${esc(CEST[k])}</span>`; };

  // --------------------------------------------------------------- Tablero
  async function vistaTablero() {
    const [comps, notas, archs] = await Promise.all([D.compromisos(), D.notas(), D.archivos()]);
    const t = hoy(); const en7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const venc = comps.filter(vencido).length;
    const prox = comps.filter((c) => c.estado === "pendiente" && c.fecha_limite && c.fecha_limite >= t && c.fecha_limite <= en7).length;
    const abiertas = notas.filter((n) => (n.tipo === "tarea" || n.tipo === "pregunta") && !n.resuelta).length;
    const cumpl = comps.filter((c) => c.estado === "cumplido").length;
    const filtro = leerFiltro();
    const proximo = (id) => comps.filter((c) => c.punto_id === id && c.estado === "pendiente").sort((a, b) => (a.fecha_limite || "9").localeCompare(b.fecha_limite || "9"))[0];

    const tarjeta = (p) => {
      const pr = proximo(p.id);
      const nn = notas.filter((n) => n.punto_id === p.id).length;
      const na = archs.filter((a) => a.punto_id === p.id).length;
      return `<a class="tarjeta" href="#/punto/${encodeURIComponent(p.id)}" data-eje="${p.eje}" data-texto="${esc((p.id + " " + p.titulo + " " + p.responsable).toLowerCase())}">
        <div class="t-cab"><span class="t-num">${esc(p.id)}</span>${chipClas(p.clasificacion)}${chipEst(p.estado)}</div>
        <h3>${esc(p.titulo)}</h3>
        <p class="t-meta">${p.responsable ? "Lleva: " + esc(p.responsable) : "Sin responsable asignado"}</p>
        <p class="t-meta ${pr && vencido(pr) ? "rojo" : ""}">${pr ? "Próximo: " + esc(fecha(pr.fecha_limite)) : "Sin compromisos pendientes"}</p>
        <p class="t-cuentas">${na} archivos · ${nn} notas</p></a>`;
    };
    const grupo = (eje, nombre) => `<section class="grupo" data-grupo="${eje}"><h2>Eje ${eje}. ${nombre}</h2>
      <div class="rejilla">${S.puntos.filter((p) => p.eje === eje).map(tarjeta).join("")}</div></section>`;

    $("#vista").innerHTML = `
      <div class="encabezado"><h1>Tablero</h1><p class="sub">Estado de los puntos, compromisos y anotaciones de los ejes 2 y 3.</p></div>
      <div class="kpis">
        <div class="kpi ${venc ? "alerta" : ""}"><p class="kpi-n">${venc}</p><p>Compromisos vencidos</p></div>
        <div class="kpi"><p class="kpi-n">${prox}</p><p>Vencen en 7 días</p></div>
        <div class="kpi"><p class="kpi-n">${cumpl}</p><p>Cumplidos con evidencia</p></div>
        <div class="kpi"><p class="kpi-n">${abiertas}</p><p>Tareas y preguntas abiertas</p></div>
      </div>
      <div class="filtros">
        <div class="seg">${["todos", "2", "3"].map((k) => `<button data-f="${k}" class="${filtro === k ? "on" : ""}">${k === "todos" ? "Ambos ejes" : "Eje " + k}</button>`).join("")}</div>
        <input type="search" id="buscar" placeholder="Buscar punto, tema o responsable">
      </div>
      ${grupo(2, "Infraestructura básica")}${grupo(3, "Seguridad, protección civil y mantenimiento")}`;

    const aplicar = () => {
      const f = leerFiltro();
      const q = $("#buscar").value.trim().toLowerCase();
      $$(".grupo").forEach((g) => (g.hidden = f !== "todos" && g.dataset.grupo !== f));
      $$(".tarjeta").forEach((t) => (t.hidden = q && !t.dataset.texto.includes(q)));
    };
    $$(".seg button").forEach((b) => (b.onclick = () => {
      guardarFiltro(b.dataset.f);
      $$(".seg button").forEach((x) => x.classList.toggle("on", x === b)); aplicar();
    }));
    $("#buscar").oninput = aplicar;
    aplicar();
  }

  // --------------------------------------------------------------- Ficha de punto
  async function vistaPunto(id) {
    const p = S.puntos.find((x) => x.id === id);
    if (!p) { $("#vista").innerHTML = `<p class="error">Ese punto no existe.</p>`; return; }
    const [comps, archs, notas] = await Promise.all([D.compromisos(id), D.archivos({ punto_id: id }), D.notas(id)]);
    const hist = await D.historialDe([id, ...comps.map((c) => c.id)]);
    const ed = puedeEditar();
    const nombreArch = Object.fromEntries(archs.map((a) => [a.id, a.nombre]));
    const i = S.puntos.indexOf(p);
    const ant = S.puntos[i - 1], sig = S.puntos[i + 1];

    $("#vista").innerHTML = `
      <p class="migas"><a href="#/">Tablero</a> › Eje ${p.eje} › Punto ${esc(p.id)}</p>
      <div class="encabezado punto-cab">
        <div><p class="sobre">Punto ${esc(p.id)}</p><h1>${esc(p.titulo)}</h1>
        <div class="chips">${chipClas(p.clasificacion)}${chipEst(p.estado)}</div></div>
        <div class="navp">${ant ? `<a class="btn-sec" href="#/punto/${encodeURIComponent(ant.id)}">‹ ${esc(ant.id)}</a>` : ""}${sig ? `<a class="btn-sec" href="#/punto/${encodeURIComponent(sig.id)}">${esc(sig.id)} ›</a>` : ""}</div>
      </div>

      <div class="dos">
        <div class="col">
          <section class="caja">
            <h2>Situación</h2>
            ${ed ? `<form id="f-punto" class="form">
              <div class="fila2">
                <label>Clasificación de la respuesta<select name="clasificacion">${opciones(CLAS, p.clasificacion)}</select></label>
                <label>Estado en la mesa<select name="estado">${opciones(EST, p.estado)}</select></label>
              </div>
              <label>Quién lo lleva (alias, nunca nombre completo)<input name="responsable" maxlength="60" value="${esc(p.responsable)}"></label>
              <label>Resumen de la respuesta institucional<textarea name="resumen" rows="3">${esc(p.resumen)}</textarea></label>
              <label>Próxima acción del movimiento<textarea name="proxima_accion" rows="2">${esc(p.proxima_accion)}</textarea></label>
              <button class="btn">Guardar cambios</button>
              <p class="mini">Cada cambio queda en el historial con autor y fecha.</p>
            </form>` : `
              <dl class="datos">
                <dt>Quién lo lleva</dt><dd>${esc(p.responsable || "Sin asignar")}</dd>
                <dt>Resumen</dt><dd>${esc(p.resumen || "—")}</dd>
                <dt>Próxima acción</dt><dd>${esc(p.proxima_accion || "—")}</dd>
              </dl>`}
            <p class="mini">Actualizado: ${esc(fechaHora(p.actualizado))}${p.actualizado_por ? " por " + esc(alias(p.actualizado_por)) : ""}</p>
          </section>

          <section class="caja">
            <h2>Compromisos de la autoridad</h2>
            <p class="mini">La clasificación de la respuesta y el cumplimiento se registran por separado. Un compromiso solo puede marcarse como cumplido con un archivo de evidencia.</p>
            ${comps.length ? `<div class="lista">${comps.map((c) => `
              <div class="item ${vencido(c) ? "item-vencido" : ""}">
                <div class="item-cab">${chipComp(c)}<span class="mini">${esc(fecha(c.fecha_limite))}</span></div>
                <p class="item-t">${esc(c.descripcion)}</p>
                <p class="mini">${c.responsable_institucional ? "Responsable: " + esc(c.responsable_institucional) + " · " : ""}${c.evidencia_requerida ? "Evidencia requerida: " + esc(c.evidencia_requerida) : ""}</p>
                ${c.evidencia_archivo ? `<p class="mini">Evidencia: ${esc(nombreArch[c.evidencia_archivo] || "archivo")}</p>` : ""}
                ${ed ? `<form class="form-linea f-comp" data-id="${c.id}">
                  <select name="estado">${opciones(CEST, c.estado)}</select>
                  <select name="evidencia_archivo"><option value="">Sin evidencia</option>${archs.map((a) => `<option value="${a.id}"${a.id === c.evidencia_archivo ? " selected" : ""}>${esc(a.nombre)}</option>`).join("")}</select>
                  <button class="btn-sec">Actualizar</button></form>` : ""}
              </div>`).join("")}</div>` : `<p class="vacio">Aún no hay compromisos registrados.</p>`}
            ${ed ? `<details class="plegable"><summary>Registrar compromiso</summary>
              <form id="f-nuevo-comp" class="form">
                <label>Compromiso, tal como quedó en la minuta<textarea name="descripcion" rows="2" required></textarea></label>
                <div class="fila2">
                  <label>Responsable institucional<input name="responsable_institucional"></label>
                  <label>Fecha límite<input type="date" name="fecha_limite"></label>
                </div>
                <label>Evidencia que lo acredita<input name="evidencia_requerida" placeholder="Por ejemplo: oficio, resultados publicados, fotografía fechada"></label>
                <button class="btn">Agregar compromiso</button>
              </form></details>` : ""}
          </section>

          <section class="caja">
            <h2>Archivos</h2>
            ${archs.length ? `<div class="lista">${archs.map((a) => filaArchivo(a)).join("")}</div>` : `<p class="vacio">Aún no hay archivos en este punto.</p>`}
            ${ed ? formSubir(p.eje, p.id) : ""}
          </section>
        </div>

        <div class="col">
          <section class="caja">
            <h2>Anotaciones</h2>
            <form id="f-nota" class="form">
              <div class="fila2"><label>Tipo<select name="tipo">${opciones(TNOTA, "nota")}</select></label></div>
              <label>Texto<textarea name="texto" rows="3" maxlength="5000" required placeholder="Sin nombres de personas ni datos personales."></textarea></label>
              <button class="btn">Agregar anotación</button>
            </form>
            ${notas.length ? `<div class="lista">${notas.map((n) => `
              <div class="nota ${n.resuelta ? "resuelta" : ""}">
                <div class="item-cab"><span class="chip n-${n.tipo}">${esc(TNOTA[n.tipo])}</span><span class="mini">${esc(alias(n.autor))} · ${esc(fechaHora(n.creado))}</span></div>
                <p>${esc(n.texto).replace(/\n/g, "<br>")}</p>
                ${(n.autor === S.yo.id || esAdmin()) ? `<div class="acciones">
                  ${(n.tipo === "tarea" || n.tipo === "pregunta") ? `<button class="enlace" data-resolver="${n.id}" data-v="${n.resuelta ? 0 : 1}">${n.resuelta ? "Reabrir" : "Marcar como resuelta"}</button>` : ""}
                  <button class="enlace rojo" data-borrar="${n.id}">Borrar</button></div>` : ""}
              </div>`).join("")}</div>` : `<p class="vacio">Sin anotaciones todavía.</p>`}
          </section>

          <section class="caja">
            <h2>Historial</h2>
            ${hist.length ? `<ul class="historial">${hist.slice(0, 40).map((h) => `<li><span class="mini">${esc(fechaHora(h.creado))} · ${esc(alias(h.autor))}</span><br>
              ${h.tabla === "compromisos" ? "Compromiso: " : ""}${esc(nombreCampo(h.campo))}: <s>${esc(valorLegible(h.campo, h.antes))}</s> → <b>${esc(valorLegible(h.campo, h.despues))}</b></li>`).join("")}</ul>` : `<p class="vacio">Sin cambios registrados.</p>`}
          </section>
        </div>
      </div>`;

    if (ed) {
      $("#f-punto").onsubmit = async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        if (await intentar(() => D.editarPunto(id, f), "Cambios guardados.")) enrutar();
      };
      $$(".f-comp").forEach((f) => (f.onsubmit = async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target));
        if (v.estado === "cumplido" && !v.evidencia_archivo) { aviso("Para marcarlo como cumplido, primero sube y elige el archivo de evidencia.", "error"); return; }
        v.evidencia_archivo = v.evidencia_archivo || null;
        if (await intentar(() => D.editarCompromiso(f.dataset.id, v), "Compromiso actualizado.")) enrutar();
      }));
      $("#f-nuevo-comp").onsubmit = async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target));
        v.fecha_limite = v.fecha_limite || null; v.punto_id = id; v.creado_por = S.yo.id;
        if (await intentar(() => D.crearCompromiso(v), "Compromiso registrado.")) enrutar();
      };
      conectarSubida();
    }
    $("#f-nota").onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target));
      if (await intentar(() => D.crearNota({ punto_id: id, tipo: v.tipo, texto: v.texto.trim() }), "Anotación agregada.")) enrutar();
    };
    $$("[data-resolver]").forEach((b) => (b.onclick = async () => {
      if (await intentar(() => D.editarNota(b.dataset.resolver, { resuelta: b.dataset.v === "1" }))) enrutar();
    }));
    $$("[data-borrar]").forEach((b) => (b.onclick = () => confirmar(b, async () => {
      if ((await intentar(() => D.borrarNota(b.dataset.borrar), "Anotación borrada.")) !== null) enrutar();
    })));
    conectarDescargas();
  }

  const nombreCampo = (c) => ({ clasificacion: "Clasificación", estado: "Estado", responsable: "Responsable", resumen: "Resumen", proxima_accion: "Próxima acción", evidencia_archivo: "Evidencia", fecha_limite: "Fecha límite", descripcion: "Descripción", responsable_institucional: "Responsable institucional", evidencia_requerida: "Evidencia requerida" }[c] || c);
  const valorLegible = (campo, v) => {
    if (v == null || v === "") return "—";
    if (campo === "clasificacion") return CLAS[v] || v;
    if (campo === "estado") return EST[v] || CEST[v] || v;
    if (campo === "evidencia_archivo") return "archivo";
    return String(v).length > 80 ? String(v).slice(0, 80) + "…" : v;
  };

  function filaArchivo(a, conPunto) {
    return `<div class="archivo">
      <div><p class="item-t">${esc(a.nombre)}</p>
      <p class="mini">${conPunto ? (a.punto_id ? "Punto " + esc(a.punto_id) + " · " : "General Eje " + a.eje + " · ") : ""}${esc(TARCH[a.tipo] || a.tipo)} · <span class="${a.uso === "interno" ? "interno" : ""}">${esc(USO[a.uso])}</span> · ${esc(tam(a.tamano))} · ${esc(fecha(a.creado))} · ${esc(alias(a.subido_por))}</p></div>
      <button class="btn-sec" data-descargar="${esc(a.ruta)}">Descargar</button></div>`;
  }

  function formSubir(eje, puntoId) {
    return `<details class="plegable"><summary>Subir archivo</summary>
      <form id="f-subir" class="form" data-eje="${eje}" data-punto="${esc(puntoId || "")}">
        <label>Archivo (máximo 50 MB)<input type="file" name="archivo" required></label>
        <div class="fila2">
          <label>Tipo<select name="tipo">${opciones(TARCH, "analisis")}</select></label>
          <label>Uso<select name="uso">${opciones(USO, "interno")}</select></label>
        </div>
        ${puntoId ? "" : `<label>Eje<select name="eje"><option value="2">Eje 2</option><option value="3">Eje 3</option></select></label>`}
        <p class="mini">Las fotos se suben sin datos de ubicación. A los PDF quítales antes los datos de autor (Archivo › Propiedades).</p>
        <button class="btn">Subir</button>
      </form></details>`;
  }

  function conectarSubida() {
    const f = $("#f-subir"); if (!f) return;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      let archivo = fd.get("archivo");
      if (!archivo || !archivo.size) return;
      if (archivo.size > 52428800) { aviso("El archivo supera 50 MB.", "error"); return; }
      archivo = await limpiarImagen(archivo);
      const meta = { eje: Number(fd.get("eje") || f.dataset.eje), punto_id: f.dataset.punto || null, tipo: fd.get("tipo"), uso: fd.get("uso") };
      f.querySelector("button").disabled = true;
      const r = await intentar(() => D.subirArchivo(archivo, meta), "Archivo subido.");
      f.querySelector("button").disabled = false;
      if (r) enrutar();
    };
  }

  // Quita metadatos (EXIF, ubicación) de fotos volviendo a dibujarlas.
  async function limpiarImagen(archivo) {
    if (!/^image\/(jpeg|png|webp)$/.test(archivo.type)) return archivo;
    try {
      const bmp = await createImageBitmap(archivo);
      const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, archivo.type, 0.92));
      return blob ? new File([blob], archivo.name, { type: archivo.type }) : archivo;
    } catch (e) { return archivo; }
  }

  function conectarDescargas() {
    $$("[data-descargar]").forEach((b) => (b.onclick = async () => {
      const url = await intentar(() => D.enlaceArchivo(b.dataset.descargar));
      if (!url) return;
      const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener";
      if (url.startsWith("blob:")) a.download = "";
      document.body.appendChild(a); a.click(); a.remove();
    }));
  }

  // --------------------------------------------------------------- Calendario
  async function vistaCalendario() {
    const comps = await D.compromisos();
    const t = hoy(); const en7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const tit = (id) => (S.puntos.find((p) => p.id === id) || {}).titulo || "";
    const grupos = [
      ["Vencidos", comps.filter(vencido)],
      ["Próximos 7 días", comps.filter((c) => c.estado === "pendiente" && c.fecha_limite && c.fecha_limite >= t && c.fecha_limite <= en7)],
      ["Más adelante", comps.filter((c) => c.estado === "pendiente" && c.fecha_limite && c.fecha_limite > en7)],
      ["Sin fecha", comps.filter((c) => c.estado === "pendiente" && !c.fecha_limite)],
      ["Modificados", comps.filter((c) => c.estado === "modificado")],
      ["Cumplidos con evidencia", comps.filter((c) => c.estado === "cumplido")],
    ];
    $("#vista").innerHTML = `<div class="encabezado"><h1>Calendario de compromisos</h1>
      <p class="sub">Fechas límite de lo que la autoridad se comprometió a cumplir.</p></div>
      ${grupos.map(([n, l]) => `<section class="caja"><h2>${n} <span class="cuenta">${l.length}</span></h2>
        ${l.length ? `<div class="lista">${l.map((c) => `<a class="item enlace-item ${vencido(c) ? "item-vencido" : ""}" href="#/punto/${encodeURIComponent(c.punto_id)}">
          <div class="item-cab">${chipComp(c)}<span class="mini">${esc(fecha(c.fecha_limite))} · Punto ${esc(c.punto_id)}. ${esc(tit(c.punto_id))}</span></div>
          <p class="item-t">${esc(c.descripcion)}</p>
          <p class="mini">${esc(c.responsable_institucional || "")}</p></a>`).join("")}</div>` : `<p class="vacio">Nada en este grupo.</p>`}
      </section>`).join("")}`;
  }

  // --------------------------------------------------------------- Biblioteca
  async function vistaBiblioteca() {
    const archs = await D.archivos();
    $("#vista").innerHTML = `<div class="encabezado"><h1>Biblioteca</h1>
      <p class="sub">Todos los documentos de los ejes 2 y 3. Los marcados como uso interno no deben circular fuera del movimiento.</p></div>
      <div class="filtros">
        <select id="b-eje"><option value="">Ambos ejes</option><option value="2">Eje 2</option><option value="3">Eje 3</option></select>
        <select id="b-tipo"><option value="">Todos los tipos</option>${opciones(TARCH, "")}</select>
        <select id="b-uso"><option value="">Cualquier uso</option>${opciones(USO, "")}</select>
        <input type="search" id="b-q" placeholder="Buscar por nombre o punto">
      </div>
      <section class="caja"><div class="lista" id="b-lista"></div></section>
      ${puedeEditar() ? `<section class="caja"><h2>Subir documento general</h2>${formSubir(2, "")}</section>` : ""}`;
    const pintar = () => {
      const e = $("#b-eje").value, ti = $("#b-tipo").value, u = $("#b-uso").value, q = $("#b-q").value.trim().toLowerCase();
      const l = archs.filter((a) => (!e || String(a.eje) === e) && (!ti || a.tipo === ti) && (!u || a.uso === u) &&
        (!q || (a.nombre + " " + (a.punto_id || "")).toLowerCase().includes(q)));
      $("#b-lista").innerHTML = l.length ? l.map((a) => filaArchivo(a, true)).join("") : `<p class="vacio">No hay documentos con esos filtros.</p>`;
      conectarDescargas();
    };
    ["#b-eje", "#b-tipo", "#b-uso", "#b-q"].forEach((s) => ($(s).oninput = pintar));
    pintar(); conectarSubida();
  }

  // --------------------------------------------------------------- Mesas
  async function vistaMesas() {
    const ses = await D.sesiones();
    $("#vista").innerHTML = `<div class="encabezado"><h1>Sesiones de la mesa</h1>
      <p class="sub">Registro de cada sesión: puntos tratados, resumen y acuerdos.</p></div>
      ${puedeEditar() ? `<section class="caja"><details class="plegable"${ses.length ? "" : " open"}><summary>Registrar sesión</summary>
        <form id="f-sesion" class="form">
          <div class="fila2"><label>Fecha<input type="date" name="fecha" value="${hoy()}" required></label>
          <label>Eje<select name="eje"><option value="2">Eje 2</option><option value="3">Eje 3</option></select></label></div>
          <label>Puntos tratados (separados por coma)<input name="puntos" placeholder="2.9, 2.4"></label>
          <label>Resumen<textarea name="resumen" rows="3"></textarea></label>
          <label>Acuerdos<textarea name="acuerdos" rows="3"></textarea></label>
          <button class="btn">Guardar sesión</button>
        </form></details></section>` : ""}
      ${ses.length ? ses.map((s) => `<section class="caja">
        <h2>${esc(fecha(s.fecha))} · Eje ${s.eje}</h2>
        <p class="chips">${(s.puntos || []).map((p) => `<a class="chip e-tratado" href="#/punto/${encodeURIComponent(p)}">${esc(p)}</a>`).join("")}</p>
        ${s.resumen ? `<h3>Resumen</h3><p>${esc(s.resumen).replace(/\n/g, "<br>")}</p>` : ""}
        ${s.acuerdos ? `<h3>Acuerdos</h3><p>${esc(s.acuerdos).replace(/\n/g, "<br>")}</p>` : ""}
        <p class="mini">Registró: ${esc(alias(s.autor))}</p></section>`).join("") : `<p class="vacio">Aún no hay sesiones registradas.</p>`}`;
    const f = $("#f-sesion");
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      v.eje = Number(v.eje);
      v.puntos = v.puntos.split(",").map((x) => x.trim()).filter((x) => S.puntos.some((p) => p.id === x));
      if (await intentar(() => D.crearSesion(v), "Sesión registrada.")) enrutar();
    };
  }

  // --------------------------------------------------------------- Perfil y administración
  async function vistaPerfil() {
    const fs = await D.factores().catch(() => []);
    const activo = fs.find((f) => f.status === "verified");
    const lista = Object.values(S.perfiles);
    $("#vista").innerHTML = `<div class="encabezado"><h1>Mi cuenta</h1><p class="sub">${esc(S.yo.correo || "")} · ${esc(ROL[S.yo.rol])}</p></div>
      <div class="dos"><div class="col">
        <section class="caja"><h2>Alias</h2>
          <form id="f-alias" class="form"><label>Cómo te ven los demás (no uses tu nombre completo)<input name="alias" maxlength="40" value="${esc(S.yo.alias)}" required></label>
          <button class="btn">Guardar</button></form></section>
        <section class="caja"><h2>Contraseña</h2>
          <form id="f-clave" class="form"><label>Nueva contraseña (mínimo 10 caracteres)<input type="password" name="clave" minlength="10" autocomplete="new-password" required></label>
          <button class="btn">Cambiar contraseña</button></form></section>
        <section class="caja"><h2>Verificación en dos pasos</h2>
          ${activo ? `<p>Activada. Al entrar se te pedirá el código de tu aplicación.</p><button class="btn-sec" id="quitar-mfa" data-id="${activo.id}">Desactivar</button>`
            : `<p>Recomendada para todas las cuentas. Necesitas una aplicación de autenticación (por ejemplo, Google Authenticator, Aegis o 2FAS).</p>
               <button class="btn" id="activar-mfa">Activar</button><div id="mfa-paso"></div>`}
        </section>
      </div><div class="col">
        ${esAdmin() ? `<section class="caja"><h2>Integrantes y roles</h2>
          <p class="mini">Las invitaciones se envían desde el panel de Supabase (ver INSTALACION.md). Aquí se asignan los roles.</p>
          <div class="lista">${lista.map((p) => `<form class="form-linea f-rol" data-id="${p.id}">
            <span class="item-t">${esc(p.alias)}</span><select name="rol">${opciones(ROL, p.rol)}</select><button class="btn-sec">Guardar</button></form>`).join("")}</div>
          <p class="mini">Lectura: ve todo y anota. Edición: además sube archivos y actualiza puntos y compromisos. Administración: además asigna roles y borra.</p>
        </section>` : `<section class="caja"><h2>Tu rol</h2><p>${esc(ROL[S.yo.rol])}. Si necesitas otro rol, pídelo a la administración del sitio.</p></section>`}
      </div></div>`;

    $("#f-alias").onsubmit = async (e) => {
      e.preventDefault();
      if (await intentar(() => D.editarPerfil(S.yo.id, { alias: new FormData(e.target).get("alias").trim() }), "Alias guardado.")) iniciar();
    };
    $("#f-clave").onsubmit = async (e) => {
      e.preventDefault();
      if (await intentar(() => D.cambiarClave(new FormData(e.target).get("clave")), "Contraseña actualizada.")) e.target.reset();
    };
    $$(".f-rol").forEach((f) => (f.onsubmit = async (e) => {
      e.preventDefault();
      if (await intentar(() => D.editarPerfil(f.dataset.id, { rol: new FormData(f).get("rol") }), "Rol actualizado.")) enrutar();
    }));
    const q = $("#quitar-mfa");
    if (q) q.onclick = () => confirmar(q, async () => { if (await intentar(() => D.quitarMfa(q.dataset.id), "Desactivada.")) enrutar(); });
    const a = $("#activar-mfa");
    if (a) a.onclick = async () => {
      const r = await intentar(() => D.inscribirMfa()); if (!r) return;
      $("#mfa-paso").innerHTML = `<p>1. Escanea este código con tu aplicación:</p>
        <img class="qr" src="${esc(r.totp.qr_code)}" alt="Código QR para la aplicación de autenticación">
        <p class="mini">Si no puedes escanearlo, escribe esta clave: <code>${esc(r.totp.secret)}</code></p>
        <form id="f-mfa-ok" class="form"><label>2. Escribe el código de 6 dígitos<input name="codigo" inputmode="numeric" maxlength="6" required></label>
        <button class="btn">Confirmar</button></form>`;
      $("#f-mfa-ok").onsubmit = async (e) => {
        e.preventDefault();
        if (await intentar(() => D.verificarMfa(r.id, new FormData(e.target).get("codigo")), "Verificación en dos pasos activada.")) enrutar();
      };
    };
  }

  // --------------------------------------------------------------- Arranque
  async function iniciar() {
    if (/clave=nueva|bienvenida=1/.test(location.search)) {
      const s0 = await D.sesion().catch(() => null);
      if (s0) { vistaNuevaClave(); return; }
    }
    const s = await D.sesion().catch(() => null);
    if (!s) { S.yo = null; vistaEntrar(); return; }
    const nivel = await D.nivelMfa().catch(() => null);
    if (nivel && nivel.nextLevel === "aal2" && nivel.currentLevel !== "aal2") {
      const fs = await D.factores(); const f = fs.find((x) => x.status === "verified");
      if (f) { vistaMfa(f.id); return; }
    }
    S.yo = await D.yo().catch(() => null);
    if (!S.yo) {
      pantallaAcceso(`<p class="error">Tu cuenta no tiene acceso a este sitio. Pide a la administración que revise tu invitación.</p><button class="btn-sec" id="s2">Salir</button>`);
      $("#s2").onclick = async () => { await D.salir(); vistaEntrar(); };
      return;
    }
    marco(); enrutar();
  }

  if (D.sinServidor) {
    pantallaAcceso(`<p>El sitio se está configurando. El acceso será solo por invitación; si formas parte del movimiento, la administración te enviará un correo cuando esté listo.</p>`);
    return;
  }
  window.addEventListener("hashchange", () => { if (S.yo) enrutar(); });
  D.alCambiarSesion((s, ev) => {
    if (ev === "PASSWORD_RECOVERY") { history.replaceState(null, "", location.pathname + "?clave=nueva"); vistaNuevaClave(); return; }
    if (!s && S.yo) { S.yo = null; vistaEntrar(); }
  });
  iniciar();
})();

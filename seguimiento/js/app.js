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
  // Fondo del inicio de sesión: fotos de la Unidad que se alternan con un fundido.
  const FONDOS = ["mural", "patio", "rectoria", "biblioteca", "entrada", "edificio-l"];
  const SEGUNDOS_POR_FOTO = 4;
  let carrusel = null;
  function detenerCarrusel() { if (carrusel) { clearInterval(carrusel); carrusel = null; } }
  function iniciarCarrusel() {
    detenerCarrusel();
    const caja = $(".carrusel"); if (!caja) return;
    caja.innerHTML = FONDOS.map((n, i) => `<div class="foto${i === 0 ? " activa" : ""}" data-n="${n}">
      <img class="relleno" alt="" ${i === 0 ? `src="img/acceso/${n}-b.webp"` : ""}><img class="nitida" alt="" ${i === 0 ? `src="img/acceso/${n}.webp"` : ""}></div>`).join("");
    const fotos = $$(".foto", caja);
    const cargar = (f) => { const n = f.dataset.n; const [b, d] = f.querySelectorAll("img"); if (!d.src) { b.src = `img/acceso/${n}-b.webp`; d.src = `img/acceso/${n}.webp`; } };
    let i = 0;
    cargar(fotos[1]);
    carrusel = setInterval(() => {
      if (!document.body.contains(caja)) { detenerCarrusel(); return; }
      const sig = (i + 1) % fotos.length;
      cargar(fotos[sig]); cargar(fotos[(sig + 1) % fotos.length]);
      fotos[i].classList.remove("activa"); fotos[sig].classList.add("activa"); i = sig;
    }, SEGUNDOS_POR_FOTO * 1000);
  }
  function pantallaAcceso(html) {
    $("#app").innerHTML = `<main class="acceso"><div class="carrusel" aria-hidden="true"></div><div class="acceso-caja">
      <p class="sobre">${esc(C.ORGANIZACION)}</p><h1>${esc(C.NOMBRE_SITIO)}</h1>${html}</div></main>
      <div id="aviso" class="aviso" hidden></div>`;
    iniciarCarrusel();
  }
  const campoCodigo = (etq) => `<label>${etq}<input name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>`;

  function vistaEntrar() {
    pantallaAcceso(`
      ${D.demo ? `<p class="nota-demo">Modo demostración: escribe cualquier usuario y contraseña. Los datos solo se guardan en este navegador.</p>` : ""}
      <form id="f-entrar" class="form">
        <label>Usuario<input name="usuario" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label>Contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
        <div id="caja-codigo" hidden>${campoCodigo("Código de 6 dígitos de tu app")}</div>
        <button class="btn">Entrar</button>
      </form>
      <p class="pie-acceso">El acceso es solo con cuenta del movimiento. Si olvidaste tu contraseña, pide a la administración un enlace para restablecerla.</p>`);
    const caja = $("#caja-codigo"), cod = caja.querySelector("input");
    cod.required = false;
    $("#f-entrar").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target), btn = e.target.querySelector("button");
      btn.disabled = true; btn.textContent = "Verificando…";
      const r = await intentar(() => D.entrar(f.get("usuario"), f.get("clave"), f.get("codigo")));
      btn.disabled = false; btn.textContent = "Entrar";
      if (r && r.requiere_codigo) { caja.hidden = false; cod.required = true; cod.focus(); aviso("Tu cuenta tiene app de códigos: escribe el código de 6 dígitos."); return; }
      if (r) iniciar();
    };
  }

  function vistaInstalar() {
    pantallaAcceso(`
      <p>El sitio todavía no tiene cuentas. Escribe la <b>clave de instalación</b> que se configuró en el servidor para crear la primera cuenta de administración.</p>
      <form id="f-instalar" class="form">
        <label>Clave de instalación<input type="password" name="clave" autocomplete="off" required></label>
        <label class="ver"><input type="checkbox" id="ver-clave"> Mostrar lo que escribo</label>
        <button class="btn">Continuar</button>
      </form>
      <p class="pie-acceso">No importan mayúsculas, acentos ni espacios de más. Si tu navegador rellenó el campo solo, bórralo y escríbela a mano.</p>`);
    const campo = $("#f-instalar input[name=clave]");
    campo.value = "";
    $("#ver-clave").onchange = (e) => { campo.type = e.target.checked ? "text" : "password"; };
    $("#f-instalar").onsubmit = async (e) => {
      e.preventDefault();
      const t = await intentar(() => D.instalar(new FormData(e.target).get("clave")));
      if (t) vistaInvitacion(t);
    };
  }

  // Enlace de invitación (cuenta nueva) o de restablecimiento (contraseña y teléfono nuevos).
  async function vistaInvitacion(t) {
    history.replaceState(null, "", location.pathname);
    pantallaAcceso(`<p class="cargando">Revisando el enlace…</p>`);
    let inv;
    try { inv = await D.verInvitacion(t); }
    catch (e) { pantallaAcceso(`<p class="error">${esc(e.message)}</p><a class="btn-sec" href="${esc(location.pathname)}">Ir al inicio</a>`); return; }
    const alta = inv.tipo === "alta";
    pantallaAcceso(`
      <p>${alta ? `Te invitaron con rol de <b>${esc(ROL[inv.rol] || inv.rol)}</b>. Elige tu usuario y contraseña.` : `Restablecer la cuenta <b>${esc(inv.usuario)}</b>: elige una contraseña nueva.`}</p>
      <form id="f-inv" class="form">
        ${alta ? `<label>Usuario (para entrar; minúsculas, números, punto o guion)<input name="usuario" pattern="[a-z0-9._\\-]{3,40}" autocapitalize="none" spellcheck="false" autocomplete="username" required></label>
        <label>Alias (como te verán los demás; no uses tu nombre completo)<input name="alias" maxlength="40" required></label>` : ""}
        <label>Contraseña (mínimo 12 caracteres)<input type="password" name="clave" minlength="12" autocomplete="new-password" required></label>
        <label>Repite la contraseña<input type="password" name="clave2" minlength="12" autocomplete="new-password" required></label>
        <button class="btn">Continuar</button>
      </form>
      <p class="pie-acceso">Usa una contraseña que no uses en ningún otro lado. Tu usuario y alias no deben revelar tu identidad.</p>`);
    $("#f-inv").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (f.get("clave") !== f.get("clave2")) { aviso("Las contraseñas no coinciden.", "error"); return; }
      const btn = e.target.querySelector("button"); btn.disabled = true; btn.textContent = "Preparando…";
      const r = await intentar(() => D.aceptarInvitacion(t, { usuario: f.get("usuario"), alias: f.get("alias"), clave: f.get("clave") }));
      btn.disabled = false; btn.textContent = "Continuar";
      if (r) { aviso("Cuenta lista."); iniciar(); }
    };
  }

  // La librería del código QR (57 KB) solo se descarga cuando alguien activa la verificación en dos pasos.
  let qrListo = null;
  function cargarQR() {
    if (window.qrcode) return Promise.resolve();
    if (!qrListo) qrListo = new Promise((ok, mal) => {
      const sc = document.createElement("script");
      sc.src = "vendor/qrcode.js"; sc.onload = ok; sc.onerror = () => { qrListo = null; mal(new Error("No se pudo cargar el código QR.")); };
      document.head.appendChild(sc);
    });
    return qrListo;
  }
  function qrSvg(texto) {
    try { const q = window.qrcode(0, "M"); q.addData(texto); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    catch (e) { return ""; }
  }
  function pintarQR(caja, texto) {
    if (!caja) return;
    cargarQR().then(() => { caja.innerHTML = qrSvg(texto); }).catch(() => { caja.innerHTML = `<p class="mini">No se pudo dibujar el código; usa la clave escrita abajo.</p>`; });
  }

  function pasoCodigo(t, r) {
    pantallaAcceso(`
      <p><b>Último paso: verificación en dos pasos.</b> Abre una app de autenticación (Google Authenticator, Aegis, 2FAS o similar) y escanea este código.</p>
      <div class="qr" id="qr-alta"></div>
      <p class="mini">Si no puedes escanearlo, agrega la cuenta a mano con esta clave: <code>${esc(r.secreto)}</code></p>
      <form id="f-cod" class="form">${campoCodigo("Escribe el código de 6 dígitos que muestra la app")}<button class="btn">Confirmar y entrar</button></form>
      <p class="pie-acceso">Tu usuario es <b>${esc(r.usuario)}</b>. Para entrar siempre necesitarás usuario, contraseña y el código de la app.</p>`);
    pintarQR($("#qr-alta"), r.uri);
    $("#f-cod").onsubmit = async (e) => {
      e.preventDefault();
      const ok = await intentar(() => D.confirmarInvitacion(t, new FormData(e.target).get("codigo")), "Cuenta lista.");
      if (ok) iniciar();
    };
  }

  // --------------------------------------------------------------- Estructura principal
  // Fondo del sitio: las mismas fotos, suavemente difuminadas, cambiando más despacio.
  const SEGUNDOS_FONDO = 8;
  let fondoTimer = null;
  function iniciarFondo() {
    const caja = $(".fondo"); if (!caja || caja.dataset.listo) return;
    caja.dataset.listo = "1";
    caja.innerHTML = FONDOS.map((n, i) => `<img class="fondo-foto${i === 0 ? " activa" : ""}" alt="" data-n="${n}" ${i === 0 ? `src="img/acceso/${n}-m.webp"` : ""}>`).join("");
    const fotos = $$(".fondo-foto", caja);
    const cargar = (f) => { if (!f.getAttribute("src")) f.src = `img/acceso/${f.dataset.n}-m.webp`; };
    cargar(fotos[1]);
    let i = 0;
    clearInterval(fondoTimer);
    fondoTimer = setInterval(() => {
      if (document.hidden) return;
      const sig = (i + 1) % fotos.length;
      cargar(fotos[sig]); cargar(fotos[(sig + 1) % fotos.length]);
      fotos[i].classList.remove("activa"); fotos[sig].classList.add("activa"); i = sig;
    }, SEGUNDOS_FONDO * 1000);
  }

  function marco() {
    detenerCarrusel();
    iniciarFondo();
    $("#app").innerHTML = `
      <header class="barra">
        <a class="marca" href="#/"><span class="marca-sobre">${esc(C.ORGANIZACION)}</span><span class="marca-titulo">${esc(C.NOMBRE_SITIO)}</span></a>
        <nav class="menu">
          <a class="volver" href="/">← meuami.org</a><a href="#/" data-ruta="">Tablero</a><a href="#/calendario" data-ruta="calendario">Calendario</a>
          <a href="#/perfil" data-ruta="perfil" title="${esc(S.yo.alias)} · ${esc(ROL[S.yo.rol])}">Mi cuenta</a>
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
    const ocultos = C.PUNTOS_OCULTOS || [];
    S.puntos = puntos.filter((p) => !ocultos.includes(p.id));
  }

  // Si alguien edita un campo o tiene abierto un formulario, una actualización en segundo plano no debe borrarle lo escrito.
  const editando = () => !!document.activeElement?.closest("input, textarea, select") || !!$("#vista details[open] form, #vista form.form textarea:not(:placeholder-shown)");

  async function enrutar(silencioso) {
    if (!S.yo) return;
    if (silencioso === true) {
      const y = window.scrollY;
      try { await cargarBase(); await vistaDe(); window.scrollTo(0, y); } catch (e) { /* se queda la vista actual */ }
      return;
    }
    const [ruta, arg] = location.hash.replace(/^#\/?/, "").split("/");
    $$(".menu a").forEach((a) => a.classList.toggle("activo", a.dataset.ruta === (ruta || "")));
    const v = $("#vista");
    const misma = location.hash === enrutar.anterior;
    enrutar.anterior = location.hash;
    const y = window.scrollY;
    // Sin "Cargando…": la vista actual se atenúa y la nueva entra con un fundido.
    v.classList.add("saliendo"); document.body.classList.add("ocupado");
    if (!v.children.length) v.innerHTML = `<p class="cargando">Cargando…</p>`;
    try {
      await cargarBase();
      await vistaDe();
    } catch (e) {
      v.innerHTML = `<p class="error">No se pudo cargar: ${esc(e.message)}</p>`;
    }
    document.body.classList.remove("ocupado");
    v.classList.remove("saliendo");
    if (misma) { window.scrollTo(0, y); return; }
    window.scrollTo(0, 0);
    v.classList.remove("entrando"); void v.offsetWidth; v.classList.add("entrando");
  }

  function vistaDe() {
    const [ruta, arg] = location.hash.replace(/^#\/?/, "").split("/");
    if (ruta === "punto" && arg) return vistaPunto(decodeURIComponent(arg));
    if (ruta === "calendario") return vistaCalendario();
    if (ruta === "perfil") return vistaPerfil();
    return vistaTablero();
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
        <div class="t-cab"><span class="t-num">${esc(p.id)}</span>${chipClas(p.clasificacion)}</div>
        <h3>${esc(p.titulo)}</h3>
        ${p.responsable ? `<p class="t-meta">Lleva: ${esc(p.responsable)}</p>` : ""}
        ${pr ? `<p class="t-meta ${vencido(pr) ? "rojo" : ""}">${vencido(pr) ? "Vencido" : "Próximo"}: ${esc(fecha(pr.fecha_limite))}</p>` : ""}
        ${na || nn ? `<p class="t-cuentas">${[na ? na + (na === 1 ? " archivo" : " archivos") : "", nn ? nn + (nn === 1 ? " nota" : " notas") : ""].filter(Boolean).join(" · ")}</p>` : ""}</a>`;
    };
    const grupo = (eje, nombre) => `<section class="grupo" data-grupo="${eje}"><h2>Eje ${eje}. ${nombre}</h2>
      <div class="rejilla">${S.puntos.filter((p) => p.eje === eje).map(tarjeta).join("")}</div></section>`;

    $("#vista").innerHTML = `
      <div class="encabezado fila-tit"><h1>Tablero</h1><a class="pildora" href="#/calendario"><b>${cumpl}</b> ${cumpl === 1 ? "compromiso cumplido" : "compromisos cumplidos"}</a></div>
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
        <div class="chips">${chipClas(p.clasificacion)}</div></div>
        <div class="navp">${ant ? `<a class="btn-sec" href="#/punto/${encodeURIComponent(ant.id)}">‹ ${esc(ant.id)}</a>` : ""}${sig ? `<a class="btn-sec" href="#/punto/${encodeURIComponent(sig.id)}">${esc(sig.id)} ›</a>` : ""}</div>
      </div>

      <section class="caja textos">
        <details open><summary>Lo que exigimos (pliego petitorio)</summary>${parrafos(p.exigencia, "Aún no se ha cargado el texto de la exigencia.")}</details>
        <details open><summary>Respuesta institucional</summary>${parrafos(p.respuesta, "Aún no se ha cargado el texto de la respuesta.")}</details>
      </section>

      <div class="dos">
        <div class="col">
          <section class="caja">
            <h2>Situación</h2>
            ${ed ? `<form id="f-punto" class="form">
              <div class="fila2">
                <label>Clasificación<select name="clasificacion">${opciones(CLAS, p.clasificacion)}</select></label>
                <label>Quién lo lleva (alias)<input name="responsable" maxlength="60" value="${esc(p.responsable)}"></label>
              </div>
              <label>Valoración del movimiento<textarea name="resumen" rows="3">${esc(p.resumen)}</textarea></label>
              <button class="btn">Guardar</button>
            </form>` : `
              <dl class="datos">
                <dt>Quién lo lleva</dt><dd>${esc(p.responsable || "Sin asignar")}</dd>
                <dt>Valoración</dt><dd>${esc(p.resumen || "—")}</dd>
              </dl>`}
            <p class="mini">Actualizado ${esc(fechaHora(p.actualizado))}${p.actualizado_por ? " · " + esc(alias(p.actualizado_por)) : ""}</p>
          </section>

          <section class="caja">
            <h2>Compromisos de la autoridad</h2>
            ${comps.length ? `<div class="lista">${comps.map((c) => `
              <div class="item ${vencido(c) ? "item-vencido" : ""}">
                <div class="item-cab">${chipComp(c)}<span class="mini">${esc(fecha(c.fecha_limite))}</span></div>
                <p class="item-t">${esc(c.descripcion)}</p>
                ${c.responsable_institucional || c.evidencia_requerida ? `<p class="mini">${[c.responsable_institucional, c.evidencia_requerida ? "Evidencia: " + c.evidencia_requerida : ""].filter(Boolean).map(esc).join(" · ")}</p>` : ""}
                ${c.evidencia_archivo ? `<p class="mini">Acreditado con: ${esc(nombreArch[c.evidencia_archivo] || "archivo")}</p>` : ""}
                ${ed ? `<form class="form-linea f-comp" data-id="${c.id}">
                  <select name="estado">${opciones(CEST, c.estado)}</select>
                  <select name="evidencia_archivo"><option value="">Sin evidencia</option>${archs.map((a) => `<option value="${a.id}"${a.id === c.evidencia_archivo ? " selected" : ""}>${esc(a.nombre)}</option>`).join("")}</select>
                  <button class="btn-sec">Guardar</button></form>` : ""}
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
                <p class="mini">Solo se marca como cumplido con un archivo de evidencia.</p>
              </form></details>` : ""}
          </section>

          <section class="caja">
            <h2>Archivos <span class="cuenta">${archs.length}</span></h2>
            ${archs.length ? `<div class="lista-arch">${archs.slice(0, 8).map((a) => filaArchivo(a)).join("")}</div>
              ${archs.length > 8 ? `<details class="plegable"><summary>Ver los ${archs.length - 8} restantes</summary><div class="lista-arch">${archs.slice(8).map((a) => filaArchivo(a)).join("")}</div></details>` : ""}` : `<p class="vacio">Aún no hay archivos en este punto.</p>`}
            ${ed ? formSubir(p.eje, p.id) : ""}
          </section>
        </div>

        <div class="col">
          <section class="caja">
            <h2>Anotaciones</h2>
            <form id="f-nota" class="form">
              <textarea name="texto" rows="3" maxlength="5000" required placeholder="Escribe una nota, pregunta, acuerdo o tarea. Sin nombres de personas." aria-label="Anotación"></textarea>
              <div class="form-linea"><select name="tipo" aria-label="Tipo">${opciones(TNOTA, "nota")}</select><button class="btn">Agregar</button></div>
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
            <details><summary class="h2-sum">Historial <span class="cuenta">${hist.filter((h) => !["exigencia", "respuesta"].includes(h.campo)).length}</span></summary>
            ${hist.filter((h) => !["exigencia", "respuesta"].includes(h.campo)).length ? `<ul class="historial">${hist.filter((h) => !["exigencia", "respuesta"].includes(h.campo)).slice(0, 40).map((h) => `<li><span class="mini">${esc(fechaHora(h.creado))} · ${esc(alias(h.autor))}</span><br>
              ${h.tabla === "compromisos" ? "Compromiso: " : ""}${esc(nombreCampo(h.campo))}: <s>${esc(valorLegible(h.campo, h.antes))}</s> → <b>${esc(valorLegible(h.campo, h.despues))}</b></li>`).join("")}</ul>` : `<p class="vacio">Sin cambios registrados.</p>`}
            </details>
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

  const parrafos = (t, vacio) => {
    if (!t) return `<p class="vacio">${esc(vacio)}</p>`;
    return t.split(/\n{2,}/).map((x) => x.trim() === "COMPROMISOS" ? `<h3 class="sub-cita">Compromisos</h3>` : `<p>${esc(x)}</p>`).join("");
  };
  const nombreCampo = (c) => ({ clasificacion: "Clasificación", estado: "Estado", responsable: "Responsable", resumen: "Valoración", proxima_accion: "Próxima acción", evidencia_archivo: "Evidencia", fecha_limite: "Fecha límite", descripcion: "Descripción", responsable_institucional: "Responsable institucional", evidencia_requerida: "Evidencia requerida" }[c] || c);
  const valorLegible = (campo, v) => {
    if (v == null || v === "") return "—";
    if (campo === "clasificacion") return CLAS[v] || v;
    if (campo === "estado") return EST[v] || CEST[v] || v;
    if (campo === "evidencia_archivo") return "archivo";
    return String(v).length > 80 ? String(v).slice(0, 80) + "…" : v;
  };

  function filaArchivo(a, conPunto) {
    return `<div class="archivo">
      <button class="arch-nombre" data-descargar="${esc(a.id)}" title="Descargar">${esc(a.nombre)}</button>
      <span class="mini">${conPunto ? (a.punto_id ? "Punto " + esc(a.punto_id) + " · " : "General · ") : ""}${esc(tam(a.tamano))}${a.uso === "publicable" ? " · publicable" : ""}</span>
      ${esAdmin() ? `<button class="enlace rojo mini-btn" data-borrar-arch="${esc(a.id)}">Borrar</button>` : ""}
      ${a.resumen ? `<div class="arch-resumen">${a.resumen.split(/\n{2,}/).map((x) => `<p>${esc(x.trim())}</p>`).join("")}</div>` : ""}
      ${puedeEditar() ? `<details class="arch-editar"><summary>${a.resumen ? "Editar resumen" : "Agregar resumen"}</summary>
        <form class="form" data-resumen-arch="${esc(a.id)}">
          <textarea name="resumen" rows="5" maxlength="6000" placeholder="Qué es el documento, de quién y de cuándo, y qué demuestra para este punto.">${esc(a.resumen || "")}</textarea>
          <div class="acciones"><button class="btn">Guardar resumen</button></div>
        </form></details>` : ""}</div>`;
  }

  function formSubir(eje, puntoId) {
    return `<details class="plegable"><summary>Subir archivo</summary>
      <form id="f-subir" class="form" data-eje="${eje}" data-punto="${esc(puntoId || "")}">
        <label>Archivo (máximo 25 MB)<input type="file" name="archivo" required></label>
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
      if (archivo.size > 26214400) { aviso("El archivo supera 25 MB. Comprímelo o divídelo.", "error"); return; }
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
    $$("[data-borrar-arch]").forEach((b) => (b.onclick = () => confirmar(b, async () => {
      if ((await intentar(() => D.borrarArchivo(b.dataset.borrarArch), "Archivo borrado.")) !== null) enrutar();
    })));
    $$("[data-resumen-arch]").forEach((f) => (f.onsubmit = async (e) => {
      e.preventDefault();
      const resumen = f.resumen.value.trim();
      if ((await intentar(() => D.editarArchivo(f.dataset.resumenArch, { resumen }), "Resumen guardado.")) !== null) enrutar();
    }));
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
      ["Próximos", comps.filter((c) => c.estado === "pendiente" && c.fecha_limite && c.fecha_limite >= t)],
      ["Sin fecha", comps.filter((c) => c.estado === "pendiente" && !c.fecha_limite)],
      ["Modificados", comps.filter((c) => c.estado === "modificado")],
      ["Cumplidos con evidencia", comps.filter((c) => c.estado === "cumplido")],
    ];
    const conAlgo = grupos.filter(([, l]) => l.length);
    $("#vista").innerHTML = `<div class="encabezado"><h1>Calendario</h1><p class="sub">Fechas límite de lo que la autoridad se comprometió a cumplir.</p></div>
      ${conAlgo.length ? "" : `<section class="caja"><p class="vacio">Aún no hay compromisos registrados. Se agregan desde la ficha de cada punto.</p></section>`}
      ${conAlgo.map(([n, l]) => `<section class="caja"><h2>${n} <span class="cuenta">${l.length}</span></h2>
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
    $("#vista").innerHTML = `<div class="encabezado"><h1>Mesas</h1>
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
    const lista = Object.values(S.perfiles);
    $("#vista").innerHTML = `<div class="encabezado"><h1>Mi cuenta</h1><p class="sub">Usuario <b>${esc(S.yo.usuario || "")}</b> · ${esc(ROL[S.yo.rol])}</p></div>
      <div class="dos"><div class="col">
        <section class="caja"><div class="item-cab entre"><h2>Tu cuenta</h2><button class="btn-sec" id="salir2">Salir</button></div>
          <form id="f-alias" class="form-linea"><input name="alias" maxlength="40" value="${esc(S.yo.alias)}" required aria-label="Alias"><button class="btn-sec">Guardar alias</button></form>
          <p class="mini">El alias es como te ven los demás. No uses tu nombre completo.</p>
          <details class="plegable"><summary>Cambiar contraseña</summary>
            <form id="f-clave" class="form">
              <label>Contraseña actual<input type="password" name="actual" autocomplete="current-password" required></label>
              <label>Contraseña nueva (mínimo 12 caracteres)<input type="password" name="nueva" minlength="12" autocomplete="new-password" required></label>
              ${S.yo.con_codigo ? campoCodigo("Código de 6 dígitos de tu app") : ""}
              <button class="btn">Cambiar contraseña</button></form>
          </details>
          <details class="plegable"><summary>App de códigos · ${S.yo.con_codigo ? "activada" : "desactivada"}</summary>
            ${S.yo.con_codigo ? `<p class="mini">Al entrar se te pide el código de 6 dígitos.</p>
              <form id="f-quitar-cod" class="form"><label>Tu contraseña para quitarla<input type="password" name="clave" autocomplete="current-password" required></label><button class="btn-sec">Quitar app de códigos</button></form>`
            : `<p class="mini">Opcional. Protege tu cuenta si alguien llega a conocer tu contraseña.</p>
              <button class="btn-sec" id="activar-cod">Activar</button><div id="paso-cod"></div>`}
          </details>
        </section>
        ${puedeEditar() ? `<section class="caja"><h2>Subir una carpeta de documentos</h2>
          <form id="f-carpeta" class="form">
            <label>Carpeta descomprimida de un eje<input type="file" name="carpeta" webkitdirectory multiple required></label>
            <div class="form-linea"><select name="eje" aria-label="Eje"><option value="2">Eje 2</option><option value="3">Eje 3</option></select><button class="btn">Subir carpeta</button></div>
          </form>
          <p class="mini">Cada subcarpeta con número de punto (2.04_…, 3.1_…) va a ese punto; lo demás, a documentos generales del eje. No duplica lo ya subido.</p>
          <div id="carga-estado"></div>
        </section>` : ""}
      </div><div class="col">
        ${esAdmin() ? `
        <section class="caja"><h2>Integrantes</h2>
          <div class="lista">${lista.map((p) => `<div class="item">
            <div class="item-cab"><span class="item-t">${esc(p.alias)}</span><span class="mini">${esc(p.usuario || "")} · ${esc(ROL[p.rol])}${p.activa ? "" : " · desactivada"}</span></div>
            ${p.id === S.yo.id ? "" : `<form class="form-linea f-rol" data-id="${esc(p.id)}">
              <select name="rol" aria-label="Rol">${opciones(ROL, p.rol)}</select><button class="btn-sec">Guardar</button>
              <button type="button" class="enlace" data-restablecer="${esc(p.id)}">Restablecer</button>
              <button type="button" class="enlace${p.activa ? " rojo" : ""}" data-activa="${esc(p.id)}" data-v="${p.activa ? 0 : 1}">${p.activa ? "Desactivar" : "Reactivar"}</button></form>`}
          </div>`).join("")}</div>
          <div id="enlace-rst"></div>
          <details class="plegable" open><summary>Agregar cuenta</summary>
            <form id="f-cuenta" class="form">
              <div class="fila2">
                <label>Usuario<input name="usuario" pattern="[a-z0-9._\-]{3,40}" autocapitalize="none" spellcheck="false" autocomplete="off" required></label>
                <label>Alias<input name="alias" maxlength="40" autocomplete="off" required></label>
              </div>
              <div class="fila2">
                <label>Contraseña (mínimo 12)<input type="password" name="clave" minlength="12" autocomplete="new-password" required></label>
                <label>Rol<select name="rol">${opciones(ROL, "lector")}</select></label>
              </div>
              <button class="btn">Crear cuenta</button>
            </form>
            <div id="cuenta-nueva"></div>
          </details>
          <details class="plegable"><summary>Invitar con enlace</summary>
            <form id="f-invitar" class="form-linea"><select name="rol" aria-label="Rol">${opciones(ROL, "lector")}</select><button class="btn-sec">Crear enlace</button></form>
            <div id="enlace-inv"></div>
            <p class="mini">La persona elige su usuario y contraseña. El enlace sirve una vez y caduca en 72 horas.</p>
          </details>
          <details class="plegable"><summary>Importar clasificaciones (JSON)</summary>
            <form id="f-importar" class="form"><textarea name="json" rows="4" required aria-label="JSON"></textarea><button class="btn-sec">Importar</button></form>
          </details>
          <p class="mini">Lectura: ve todo y anota. Edición: además sube archivos y actualiza puntos, compromisos y sesiones. Administración: además gestiona cuentas.</p>
        </section>` : `<section class="caja"><h2>Tu rol</h2><p>${esc(ROL[S.yo.rol])}. Si necesitas otro rol, pídelo a la administración.</p></section>`}
      </div></div>`;

    $("#salir2").onclick = async () => { await D.salir(); location.hash = "#/"; vistaEntrar(); };
    $("#f-alias").onsubmit = async (e) => {
      e.preventDefault();
      if (await intentar(() => D.editarPerfil(S.yo.id, { alias: new FormData(e.target).get("alias").trim() }), "Alias guardado.")) iniciar();
    };
    const fq = $("#f-quitar-cod");
    if (fq) fq.onsubmit = async (e) => {
      e.preventDefault();
      if (await intentar(() => D.quitarCodigo(new FormData(fq).get("clave")), "App de códigos quitada.")) iniciar();
    };
    const ac = $("#activar-cod");
    if (ac) ac.onclick = async () => {
      const r = await intentar(() => D.activarCodigo()); if (!r) return;
      $("#paso-cod").innerHTML = `<p>Escanea el código con Aegis, 2FAS o Google Authenticator:</p><div class="qr" id="qr-act"></div>
        <p class="mini">O agrega la clave a mano: <code>${esc(r.secreto)}</code></p>
        <form id="f-act-cod" class="form">${campoCodigo("Código de 6 dígitos")}<button class="btn">Confirmar</button></form>`;
      pintarQR($("#qr-act"), r.uri);
      $("#f-act-cod").onsubmit = async (e) => {
        e.preventDefault();
        if (await intentar(() => D.activarCodigo(r.secreto, new FormData(e.target).get("codigo")), "App de códigos activada.")) iniciar();
      };
    };
    $("#f-clave").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (await intentar(() => D.cambiarClave(f.get("actual"), f.get("nueva"), f.get("codigo")), "Contraseña actualizada.")) e.target.reset();
    };
    const fc = $("#f-carpeta");
    if (fc) fc.onsubmit = async (e) => { e.preventDefault(); await subirCarpeta(fc); };
    if (!esAdmin()) return;
    const mostrarEnlace = (caja, t, texto) => {
      const url = location.origin + location.pathname + "#invitacion=" + t;
      $(caja).innerHTML = `<div class="enlace-caja"><p class="mini">${texto}</p><code>${esc(url)}</code><button type="button" class="btn-sec" id="${caja.slice(1)}-copiar">Copiar</button></div>`;
      $(caja + "-copiar").onclick = async () => { try { await navigator.clipboard.writeText(url); aviso("Enlace copiado."); } catch (e) { aviso("Selecciona el enlace y cópialo a mano.", "error"); } };
    };
    $("#f-cuenta").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target), btn = e.target.querySelector("button");
      btn.disabled = true; btn.textContent = "Creando…";
      const r = await intentar(() => D.crearCuenta({ usuario: f.get("usuario"), alias: f.get("alias").trim(), rol: f.get("rol"), clave: f.get("clave") }), "Cuenta creada.");
      btn.disabled = false; btn.textContent = "Crear cuenta";
      if (!r) return;
      e.target.reset();
      $("#cuenta-nueva").innerHTML = `<div class="enlace-caja"><p><b>Cuenta ${esc(r.usuario)} creada.</b> Para entrar solo necesitan el usuario y la contraseña. Pásalos por Signal o en persona, nunca por un grupo. La cuenta aparecerá en Integrantes al recargar.</p></div>`;
      const lista = await D.perfiles().catch(() => null);
      if (lista) S.perfiles = Object.fromEntries(lista.map((p) => [p.id, p]));
    };
    $("#f-invitar").onsubmit = async (e) => {
      e.preventDefault();
      const r = await intentar(() => D.crearInvitacion({ tipo: "alta", rol: new FormData(e.target).get("rol") }));
      if (r) mostrarEnlace("#enlace-inv", r.invitacion, "Enlace de invitación (una sola vez, 72 horas):");
    };
    $$(".f-rol").forEach((f) => (f.onsubmit = async (e) => {
      e.preventDefault();
      if (await intentar(() => D.editarPerfil(f.dataset.id, { rol: new FormData(f).get("rol") }), "Rol actualizado.")) enrutar();
    }));
    $$("[data-restablecer]").forEach((b) => (b.onclick = async () => {
      const r = await intentar(() => D.crearInvitacion({ tipo: "restablecer", persona: b.dataset.restablecer }));
      if (r) mostrarEnlace("#enlace-rst", r.invitacion, "Enlace para restablecer contraseña y app de códigos (una sola vez, 72 horas):");
    }));
    $$("[data-activa]").forEach((b) => (b.onclick = () => confirmar(b, async () => {
      if (await intentar(() => D.editarPerfil(b.dataset.activa, { activa: b.dataset.v === "1" }), "Cuenta actualizada.")) enrutar();
    })));
    $("#f-importar").onsubmit = async (e) => {
      e.preventDefault();
      let lista; try { lista = JSON.parse(new FormData(e.target).get("json")); } catch (er) { aviso("El texto no es un JSON válido.", "error"); return; }
      const r = await intentar(() => D.importarPuntos(lista));
      if (r) { aviso(`Se actualizaron ${r.actualizados} puntos.`); e.target.reset(); }
    };
  }

  // Carga de una carpeta completa, con las mismas reglas de herramientas/carga_inicial.mjs.
  const ADMITIDAS = /\.(pdf|jpe?g|png|webp|gif|docx?|xlsx?|pptx|odt|txt|csv|md|zip|mp3|m4a|mp4)$/i;
  function destinoDe(ruta, ejeGeneral) {
    const partes = ruta.split("/").slice(0, -1);
    for (const parte of partes) {
      const m = parte.match(/^(\d)\.(\d{1,2})(?=_|$)/);
      if (m && S.puntos.some((p) => p.id === `${m[1]}.${Number(m[2])}`)) return { eje: Number(m[1]), punto_id: `${m[1]}.${Number(m[2])}` };
    }
    return { eje: ejeGeneral, punto_id: null };
  }
  function tipoDe(n) {
    n = n.toLowerCase();
    if (/minuta|acta|acuerdo/.test(n)) return "minuta";
    if (/oficio|respuesta|constancia|contrato|licitaci|asf|contingencia|informe20|lp-/.test(n)) return "oficial";
    if (/presentaci|\.pptx$/.test(n)) return "presentacion";
    if (/foto|\.jpe?g$|\.png$|\.webp$/.test(n)) return "evidencia";
    if (/analisis|informe|ficha|cuestionamiento|exigencia|seguimiento/.test(n)) return "analisis";
    return "otro";
  }
  async function subirCarpeta(form) {
    const archivos = Array.from(form.querySelector("input[type=file]").files);
    const ejeGeneral = Number(new FormData(form).get("eje"));
    const caja = $("#carga-estado"), btn = form.querySelector("button");
    if (!archivos.length) return;
    const existentes = new Set((await D.archivos().catch(() => [])).map((a) => `${a.punto_id || "g" + a.eje}|${a.nombre}`));
    const tope = 25 * 1024 * 1024;
    let ok = 0, saltados = 0, errores = 0;
    caja.innerHTML = `<p class="mini" id="carga-prog"></p><div class="carga-lista" id="carga-lista"></div>`;
    const prog = $("#carga-prog"), lista = $("#carga-lista");
    const linea = (t, cls) => { const d = document.createElement("div"); d.textContent = t; if (cls) d.className = cls; lista.prepend(d); };
    btn.disabled = true;
    for (let i = 0; i < archivos.length; i++) {
      const f = archivos[i], ruta = f.webkitRelativePath || f.name;
      prog.textContent = `Subiendo ${i + 1} de ${archivos.length} · listos ${ok} · saltados ${saltados} · errores ${errores}`;
      if (/(^|\/)(\.|__MACOSX)/.test(ruta) || !ADMITIDAS.test(f.name)) { saltados++; continue; }
      if (f.size > tope) { saltados++; linea(`Saltado (más de 25 MB): ${ruta}`, "rojo"); continue; }
      const d = destinoDe(ruta, ejeGeneral);
      if (existentes.has(`${d.punto_id || "g" + d.eje}|${f.name}`)) { saltados++; continue; }
      try {
        await D.subirArchivo(await limpiarImagen(f), { ...d, tipo: tipoDe(f.name), uso: "interno" });
        ok++; linea(`✓ ${d.punto_id ? "Punto " + d.punto_id : "General Eje " + d.eje}: ${f.name}`);
      } catch (e) { errores++; linea(`Error en ${ruta}: ${e.message}`, "rojo"); }
    }
    prog.textContent = `Listo. Subidos ${ok} · saltados ${saltados} · errores ${errores}.`;
    btn.disabled = false;
    aviso(`Carga terminada: ${ok} archivos subidos.`);
  }

  // --------------------------------------------------------------- Arranque
  async function iniciar() {
    const m = location.hash.match(/^#invitacion=([0-9a-f]{48})$/);
    if (m) { vistaInvitacion(m[1]); return; }
    const s = await D.sesion().catch(() => null);
    if (!s) {
      S.yo = null;
      const est = await D.estado().catch((e) => ({ error: e.message }));
      if (est.error) { pantallaAcceso(`<p class="error">${esc(est.error)}</p>`); return; }
      if (!est.instalado) { vistaInstalar(); return; }
      vistaEntrar(); return;
    }
    if (D.precargar) D.precargar();
    S.yo = await D.yo().catch(() => null);
    if (!S.yo) { vistaEntrar(); return; }
    marco(); enrutar();
  }

  if (D.sinServidor) {
    pantallaAcceso(`<p>El sitio se está configurando. El acceso será solo por invitación; si formas parte del movimiento, la administración te enviará un enlace de invitación.</p>`);
    return;
  }
  window.addEventListener("hashchange", () => { if (S.yo) enrutar(); });
  window.addEventListener("hashchange", () => { if (/^#invitacion=/.test(location.hash)) iniciar(); });
  if (D.alCambiarDatos) D.alCambiarDatos(() => { if (S.yo && $("#vista") && !editando()) enrutar(true); });
  D.alCambiarSesion((s) => { if (!s && S.yo) { S.yo = null; aviso("Tu sesión terminó. Vuelve a entrar.", "error"); vistaEntrar(); } });
  iniciar();
})();

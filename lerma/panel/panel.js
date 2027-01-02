// Panel de Lerma: cuentas, secciones, permisos por sección, archivos, agenda,
// aviso y carrusel de la portada. Las reglas las aplica el servidor; esta
// página solo muestra lo que él permite.
(function () {
  "use strict";
  const C = window.LERMA_CONFIG || {};
  const BASE = String(C.SERVIDOR || "").replace(/\/+$/, "");
  const CLAVE_FICHA = "lerma_ficha", CLAVE_VISTA = "lerma_vista";
  const VUELTAS = 310000, MIN_CLAVE = 12;
  const PERM = [["ver", "Ver"], ["subir", "Subir y publicar"], ["editar", "Editar ajenas"], ["borrar", "Borrar ajenas"]];
  const FORMATOS = { tarjetas: ["Tarjetas", "Comunicados y pronunciamientos, con el texto a la vista."], lista: ["Lista", "Documentos, acuerdos y oficios, uno por renglón."], agenda: ["Agenda", "Asambleas y actividades con fecha, hora y lugar."] };
  const COLORES = { magenta: "#b0189e", azul: "#1a6fc9", morado: "#6b2fa0", verde: "#3d8b2f", naranja: "#d9661a", rojo: "#c8102e" };
  const ACEPTA = ".pdf,.jpg,.jpeg,.png,.webp,.gif,.docx,.xlsx,.pptx,.doc,.xls,.odt,.txt,.csv,.zip,.mp3,.m4a,.mp4";

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const app = $("#app"), dlg = $("#dlg");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const fechaBonita = (iso) => { const p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? `${+p[2]} ${MES[+p[1] - 1]} ${p[0]}` : esc(iso); };
  const cuando = (iso) => { try { return new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return iso; } };
  const peso = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  const hoy = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const salNueva = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const guardarS = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
  const leerS = (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };

  async function derivar(clave, sal, vueltas) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
    const s = Uint8Array.from(sal.match(/../g).map((h) => parseInt(h, 16)));
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: s, iterations: vueltas || VUELTAS, hash: "SHA-256" }, base, 256));
  }

  /* ---------- Sesión (solo en esta pestaña) ---------- */
  let ficha = null;
  try { const g = JSON.parse(leerS(CLAVE_FICHA) || "null"); if (g && new Date(g.expira) > new Date()) ficha = g.ficha; } catch (e) { /* nada */ }
  const fijarFicha = (f, expira) => { ficha = f; guardarS(CLAVE_FICHA, f ? JSON.stringify({ ficha: f, expira }) : null); };

  async function api(ruta, op) {
    op = op || {};
    const h = {};
    if (ficha) h["X-Sesion"] = ficha;
    let body;
    if (op.archivo) { body = op.archivo; h["Content-Type"] = op.archivo.type || "application/octet-stream"; }
    else if (op.cuerpo !== undefined) { body = JSON.stringify(op.cuerpo); h["Content-Type"] = "application/json"; }
    let r;
    try { r = await fetch(BASE + ruta, { method: body !== undefined ? "POST" : "GET", headers: h, body, cache: "no-store" }); }
    catch (e) { throw new Error("No hay conexión con el servidor. Revisa tu internet e intenta de nuevo."); }
    let j = null; try { j = await r.json(); } catch (e) { /* vacío */ }
    if (r.status === 401 && ficha && !/ingreso|clave|codigo/.test(ruta)) { fijarFicha(null); if (dlg.open) dlg.close(); setTimeout(pantallaIngreso, 0); }
    if (!r.ok) { const e = new Error((j && j.error) || "El servidor respondió con un error (" + r.status + ")."); e.status = r.status; throw e; }
    return j;
  }

  // Subida con progreso (fetch no informa el avance de lo que se envía).
  function subir(ruta, archivo, alAvanzar) {
    return new Promise((ok, mal) => {
      const x = new XMLHttpRequest();
      x.open("POST", BASE + ruta);
      if (ficha) x.setRequestHeader("X-Sesion", ficha);
      x.setRequestHeader("Content-Type", archivo.type || "application/octet-stream");
      x.upload.onprogress = (e) => { if (e.lengthComputable && alAvanzar) alAvanzar(e.loaded / e.total); };
      x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* nada */ }
        if (x.status >= 200 && x.status < 300) ok(j); else mal(new Error((j && j.error) || "No se pudo subir (" + x.status + ").")); };
      x.onerror = () => mal(new Error("Se cortó la conexión al subir " + archivo.name + "."));
      x.send(archivo);
    });
  }

  function aviso(msg, mal) {
    const d = document.createElement("div");
    d.className = "aviso" + (mal ? " mal" : ""); d.textContent = msg;
    $("#avisos").appendChild(d);
    setTimeout(() => d.remove(), mal ? 7000 : 3200);
  }

  async function enviar(form, fn) {
    const b = $("button[type=submit]", form);
    const caja = $(".error", form); if (caja) caja.remove();
    if (b) b.disabled = true;
    try { await fn(); }
    catch (e) {
      const d = document.createElement("div"); d.className = "error"; d.setAttribute("role", "alert"); d.textContent = e.message;
      const pie = $(".pie-dlg", form);
      if (pie) pie.before(d); else form.appendChild(d);
      d.scrollIntoView({ block: "nearest" });
    } finally { if (b && b.isConnected) b.disabled = false; }
  }

  function abrirDialogo(html, alListo) {
    dlg.innerHTML = html;
    if (!dlg.open) dlg.showModal();
    $$("[data-cerrar]", dlg).forEach((b) => (b.onclick = () => dlg.close()));
    const primero = $("input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=file]),textarea,select", dlg);
    if (primero) primero.focus();
    if (alListo) alListo($("form", dlg));
  }
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  const cabDlg = (t) => `<div class="cab-dlg"><h2 id="dlg-t">${t}</h2><button type="button" class="btn fantasma" data-cerrar aria-label="Cerrar">✕</button></div>`;

  const campoClaves = () => `
    <label for="c1">Contraseña</label><input id="c1" type="password" autocomplete="new-password" required minlength="${MIN_CLAVE}">
    <p class="ayuda">Al menos ${MIN_CLAVE} caracteres. Una frase de varias palabras es más segura y fácil de recordar.</p>
    <label for="c2">Repite la contraseña</label><input id="c2" type="password" autocomplete="new-password" required minlength="${MIN_CLAVE}">`;
  function leerClaves(form) {
    const a = $("#c1", form).value, b = $("#c2", form).value;
    if (a.length < MIN_CLAVE) throw new Error(`La contraseña debe tener al menos ${MIN_CLAVE} caracteres.`);
    if (a !== b) throw new Error("Las dos contraseñas no coinciden.");
    return a;
  }

  let yo = null, secciones = [], vista = null;
  try { vista = JSON.parse(leerS(CLAVE_VISTA) || "null"); } catch (e) { vista = null; }

  function barraSesion() {
    const s = $("#sesion");
    if (!yo) { s.innerHTML = ""; return; }
    const ini = (yo.alias || "?").trim().slice(0, 1).toUpperCase();
    s.innerHTML = `<span class="quien"><span class="ini" aria-hidden="true">${esc(ini)}</span><span>${esc(yo.alias)}</span></span><button class="btn sec chico" type="button" id="b-salir">Salir</button>`;
    $("#b-salir").onclick = async () => { try { await api("/api/salir", { cuerpo: {} }); } catch (e) { /* igual se sale */ } fijarFicha(null); yo = null; guardarS(CLAVE_VISTA, null); vista = null; pantallaIngreso(); };
  }

  /* ---------- Sin servidor, ingreso, instalación e invitaciones ---------- */

  function sinServidor() {
    app.innerHTML = `<div class="caja acento angosta"><h1>Panel en configuración</h1>
      <p>Todavía no está conectado el servidor del micrositio. Cuando esté desplegado, pon su dirección en <code>lerma/config.js</code>.</p></div>`;
  }

  function pantallaIngreso() {
    yo = null; barraSesion();
    app.innerHTML = `<form class="caja acento angosta" id="f-ing" autocomplete="on">
      <img class="logo-entrada" src="../marca.png" alt="">
      <h1 style="justify-content:center">Entrar al panel</h1>
      <p class="lede" style="text-align:center">Solo para quienes tienen cuenta. Las cuentas se crean con un enlace de invitación.</p>
      <label for="u">Usuario</label><input id="u" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="p">Contraseña</label><input id="p" type="password" autocomplete="current-password" required>
      <div id="cod" hidden><label for="k">Código de la app de autenticación</label><input id="k" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></div>
      <div class="acciones"><button type="submit" class="btn" style="width:100%">Entrar</button></div>
      <p class="ayuda" style="text-align:center">¿Olvidaste tu contraseña? Pide a la administración un enlace para poner una nueva.</p>
    </form>`;
    const f = $("#f-ing"); $("#u", f).focus();
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const usuario = $("#u", f).value.trim().toLowerCase();
      const s = await api("/api/sal", { cuerpo: { usuario } });
      const r = await api("/api/ingreso", { cuerpo: { usuario, derivada: await derivar($("#p", f).value, s.sal, s.vueltas), codigo: $("#k", f).value.trim() } });
      if (r.requiere_codigo) { $("#cod", f).hidden = false; $("#k", f).required = true; $("#k", f).focus(); throw new Error("Escribe el código de 6 dígitos de tu app."); }
      fijarFicha(r.ficha, r.expira);
      await cargar();
    }); };
  }

  function pantallaInstalar() {
    app.innerHTML = `<form class="caja acento angosta" id="f-ins">
      <h1>Instalar el panel</h1>
      <p class="lede">Solo se hace una vez: crea la primera cuenta de administración con la clave de instalación del servidor.</p>
      <label for="ci">Clave de instalación</label><input id="ci" type="password" autocomplete="off" required>
      <div class="acciones"><button type="submit" class="btn">Continuar</button></div></form>`;
    const f = $("#f-ins");
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const r = await api("/api/instalar", { cuerpo: { clave: $("#ci", f).value } });
      history.replaceState(null, "", location.pathname + "#invitacion=" + r.invitacion);
      await pantallaInvitacion(r.invitacion);
    }); };
  }

  async function pantallaInvitacion(t) {
    let inv;
    try { inv = await api("/api/invitacion?t=" + encodeURIComponent(t)); }
    catch (e) { app.innerHTML = `<div class="caja acento angosta"><h1>Enlace no válido</h1><p>${esc(e.message)}</p><div class="acciones"><button type="button" class="btn" id="b-ir">Ir a entrar</button></div></div>`; $("#b-ir").onclick = () => { history.replaceState(null, "", location.pathname); pantallaIngreso(); }; return; }
    const alta = inv.tipo === "alta";
    app.innerHTML = `<form class="caja acento angosta" id="f-inv">
      <h1>${alta ? "Crear tu cuenta" : "Poner una contraseña nueva"}</h1>
      ${alta ? `<p class="lede">${inv.admin ? "Esta cuenta tendrá <b>administración</b>: podrá crear secciones, invitar y dar permisos." : "La administración ya te dio permisos en algunas secciones."} El enlace solo sirve una vez.</p>
        <label for="iu">Usuario</label><input id="iu" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required pattern="[a-z0-9._\\-]{3,40}">
        <p class="ayuda">De 3 a 40 minúsculas, números, punto o guion. Sin tu nombre ni tu matrícula: por ejemplo <i>prensa.lerma</i>.</p>
        <label for="ia">Alias</label><input id="ia" type="text" maxlength="40" required>
        <p class="ayuda">Cómo te ven las demás cuentas en el panel (por ejemplo, tu comisión). No sale en la página pública.</p>`
      : `<p class="lede">Cuenta <b>${esc(inv.usuario)}</b>. Al guardar se cierran sus otras sesiones y se quita la app de códigos, si la tenía.</p>`}
      ${campoClaves()}
      <div class="acciones"><button type="submit" class="btn">${alta ? "Crear cuenta" : "Guardar contraseña"}</button></div></form>`;
    const f = $("#f-inv");
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const clave = leerClaves(f), sal = salNueva();
      const c = { t, sal, derivada: await derivar(clave, sal) };
      if (alta) { c.usuario = $("#iu", f).value.trim().toLowerCase(); c.alias = $("#ia", f).value.trim(); }
      const r = await api("/api/invitacion/aceptar", { cuerpo: c });
      history.replaceState(null, "", location.pathname);
      fijarFicha(r.ficha, r.expira);
      await cargar();
      aviso(alta ? "Cuenta creada. Te recomendamos activar la app de códigos en «Mi cuenta»." : "Contraseña guardada.");
    }); };
  }

  /* ---------- Con sesión ---------- */

  async function cargar(destino) {
    if (!yo) app.innerHTML = '<p class="cargando">Cargando…</p>';
    try {
      try { const r = await api("/api/inicio"); yo = r.yo; secciones = r.secciones; }
      catch (e) { if (e.status !== 404) throw e; [yo, secciones] = await Promise.all([api("/api/yo"), api("/api/secciones")]); } // servidor aún sin actualizar
    }
    catch (e) { if (e.status !== 401) app.innerHTML = `<div class="error">${esc(e.message)}</div>`; return; }
    barraSesion();
    const v = destino || vista;
    const valida = v && (v.tipo === "seccion" ? secciones.some((s) => s.id === v.id) : (v.tipo === "cuenta" || v.tipo === "subir" || yo.admin));
    ir(valida ? v : (secciones.length ? { tipo: "seccion", id: secciones[0].id } : { tipo: "cuenta" }));
  }

  function ir(v) {
    vista = v; guardarS(CLAVE_VISTA, JSON.stringify(v));
    if (dlg.open) dlg.close();
    app.innerHTML = `<div class="rejilla"><nav class="lateral" aria-label="Panel" id="lateral"></nav><div id="vista"></div></div>`;
    const lat = $("#lateral");
    const clave = JSON.stringify(v);
    const boton = (txt, v2, antes, despues) => `<button type="button" data-v='${esc(JSON.stringify(v2))}' aria-current="${JSON.stringify(v2) === clave}">${antes || ""}<span class="nom">${esc(txt)}</span>${despues || ""}</button>`;
    const puedeSubir = secciones.some((s) => s.mis_permisos.subir && s.formato !== "agenda");
    let h = puedeSubir ? `<button type="button" class="subir-doc" data-v='${esc(JSON.stringify({ tipo: "subir" }))}' aria-current="${clave === JSON.stringify({ tipo: "subir" })}"><span aria-hidden="true">＋</span><span class="nom">Subir documentos</span></button>` : "";
    h += '<div class="t">Secciones</div>';
    h += secciones.length ? secciones.map((s) => boton(s.nombre, { tipo: "seccion", id: s.id },
      `<span class="punto${s.visibilidad === "publica" ? "" : " int"}" title="${s.visibilidad === "publica" ? "Pública" : "Interna"}"></span>`, `<span class="n">${s.n}</span>`)).join("")
      : '<p class="ayuda" style="margin:4px 10px">Aún no tienes acceso a ninguna sección.</p>';
    if (yo.admin) h += '<div class="t">Administración</div>' + boton("Portada: aviso y carrusel", { tipo: "portada" }) + boton("Secciones", { tipo: "secciones" }) + boton("Cuentas y permisos", { tipo: "cuentas" }) + boton("Historial", { tipo: "historial" });
    h += '<div class="t">Tú</div>' + boton("Mi cuenta", { tipo: "cuenta" });
    lat.innerHTML = h;
    lat.onclick = (e) => { const b = e.target.closest("button[data-v]"); if (b) ir(JSON.parse(b.dataset.v)); };
    const cont = $("#vista");
    const f = { subir: vistaSubir, seccion: vistaSeccion, portada: vistaPortada, secciones: vistaSecciones, cuentas: vistaCuentas, historial: vistaHistorial, cuenta: vistaCuenta }[v.tipo] || vistaCuenta;
    f(cont, v).catch((e) => { cont.innerHTML = `<div class="error">${esc(e.message)}</div>`; });
  }
  const recargar = () => cargar(vista);

  /* ---------- Secciones y entradas ---------- */

  const puedeEditar = (e, p) => p.editar || (p.subir && e.autor === yo.id);
  const puedeBorrar = (e, p) => p.borrar || (p.subir && e.autor === yo.id);

  async function vistaSeccion(cont, v) {
    const s = secciones.find((x) => x.id === v.id);
    const p = s.mis_permisos, pub = s.visibilidad === "publica", agenda = s.formato === "agenda";
    cont.innerHTML = '<p class="cargando">Cargando…</p>';
    const ents = await api("/api/entradas?seccion=" + encodeURIComponent(s.id));
    cont.innerHTML = `<div class="cabeza"><div><h1>${esc(s.nombre)} <span class="et ${pub ? "" : "int"}">${pub ? "pública" : "interna"}</span> <span class="et gris">${esc(FORMATOS[s.formato] ? FORMATOS[s.formato][0] : "Lista")}</span></h1>
      ${s.descripcion ? `<p class="lede">${esc(s.descripcion)}</p>` : ""}</div>
      ${p.subir ? (agenda ? '<button type="button" class="btn" id="b-nueva">+ Nueva actividad</button>'
        : '<div class="acciones" style="margin:0"><button type="button" class="btn sec" id="b-nueva">Entrada sin archivo</button><button type="button" class="btn" id="b-subir">+ Subir documentos</button></div>') : ""}</div>
      ${pub ? (p.subir ? '<p class="nota">Lo que subas aquí <b>se publica de inmediato</b> en meuami.org/lerma. Revisa que no lleve datos personales (nombres, matrículas, teléfonos, firmas).</p>' : "")
        : '<p class="nota int">Sección interna: nada de aquí sale en la página pública. Solo la ven las cuentas con permiso.</p>'}
      ${ents.length > 3 ? '<div class="herr"><input type="search" id="filtro" placeholder="Buscar en esta sección…" aria-label="Buscar en esta sección"><span class="cuenta" id="cuenta"></span></div>' : ""}
      <div class="entradas" id="lista"></div>`;
    const lista = $("#lista");
    if (p.subir) $("#b-nueva").onclick = () => formEntrada(s, null);
    if ($("#b-subir")) $("#b-subir").onclick = () => ir({ tipo: "subir", id: s.id });
    const ocultas = ents.filter((e) => !e.visible).length;
    if (ocultas) lista.insertAdjacentHTML("beforebegin", `<p class="nota int">${ocultas === 1 ? "Hay 1 entrada oculta" : `Hay ${ocultas} entradas ocultas`}: no se ven en la página pública. Toca <b>Mostrar</b> en cada una para publicarla.</p>`);
    const pintar = (l) => {
      if (!ents.length) { lista.innerHTML = `<div class="vacio"><b>Todavía no hay nada aquí</b>${p.subir ? `Usa «${agenda ? "Nueva actividad" : "Subir documentos"}» para subir lo primero.` : ""}</div>`; return; }
      if (!l.length) { lista.innerHTML = '<div class="vacio">Nada coincide con la búsqueda.</div>'; return; }
      lista.innerHTML = l.map((e) => tarjetaEntrada(s, p, e)).join("");
    };
    pintar(ents);
    const fil = $("#filtro");
    if (fil) fil.oninput = () => {
      const q = norm(fil.value.trim()).split(/\s+/).filter(Boolean);
      const l = ents.filter((e) => { const h = norm([e.titulo, e.texto, e.de, e.tipo, e.lugar, e.archivos.map((a) => a.nombre).join(" ")].join(" ")); return q.every((x) => h.includes(x)); });
      $("#cuenta").textContent = q.length ? `${l.length} de ${ents.length}` : "";
      pintar(l);
    };
    lista.onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const e = ents.find((x) => x.id === b.closest(".entrada").dataset.id);
      const acc = b.dataset.acc;
      try {
        if (acc === "abrir") await abrirArchivo(s, e, b.closest("li").dataset.a);
        else if (acc === "quitar") {
          const a = e.archivos.find((x) => x.id === b.closest("li").dataset.a);
          if (!confirm(`¿Quitar el archivo «${a.nombre}»? No se puede deshacer.`)) return;
          await api("/api/archivos/borrar", { cuerpo: { id: a.id } }); aviso("Archivo quitado."); recargar();
        } else if (acc === "editar") formEntrada(s, e);
        else if (acc === "adjuntar") formAdjuntar(s, e);
        else if (acc === "fijar" || acc === "ver") {
          b.disabled = true;
          const campo = acc === "fijar" ? { fijada: !e.fijada } : { visible: !e.visible };
          await api("/api/entradas/editar", { cuerpo: { id: e.id, ...campo } });
          aviso(acc === "fijar" ? (e.fijada ? "Ya no está fijada." : "Fijada hasta arriba.") : (e.visible ? "Oculta: ya no se muestra." : "Visible otra vez."));
          recargar();
        } else if (acc === "borrar") {
          if (!confirm(`¿Borrar «${e.titulo}»${e.archivos.length ? ` y sus ${e.archivos.length} archivos` : ""}? No se puede deshacer.`)) return;
          await api("/api/entradas/borrar", { cuerpo: { id: e.id } }); aviso("Borrada."); recargar();
        }
      } catch (err) { aviso(err.message, true); }
    };
  }

  function tarjetaEntrada(s, p, e) {
    const ed = puedeEditar(e, p), bo = puedeBorrar(e, p);
    return `<article class="entrada${e.visible ? "" : " oculta"}${e.fijada ? " fijada" : ""}" data-id="${esc(e.id)}">
      <div class="meta"><span>${fechaBonita(e.fecha)}${e.hora ? " · " + esc(e.hora) + " h" : ""}</span>${e.tipo ? `<span>· ${esc(e.tipo)}</span>` : ""}
        ${e.fijada ? '<span class="et mag">fijada</span>' : ""}${e.visible ? "" : '<span class="et gris">oculta</span>'}</div>
      <h3>${esc(e.titulo)}</h3>
      ${e.lugar || e.de ? `<div class="de">${[e.lugar ? "Lugar: " + esc(e.lugar) : "", esc(e.de)].filter(Boolean).join(" · ")}</div>` : ""}
      ${e.texto ? `<details><summary>Ver texto</summary><p class="txt">${esc(e.texto)}</p></details>` : ""}
      ${e.enlace ? `<div class="de" style="margin-top:6px">Enlace: <a href="${esc(e.enlace)}" target="_blank" rel="noopener">${esc(e.enlace.replace(/^https:\/\//, "").slice(0, 60))}</a></div>` : ""}
      ${e.archivos.length ? `<ul class="archivos">${e.archivos.map((a) => `<li data-a="${esc(a.id)}"><span class="n">${esc(a.nombre)} <small>${peso(a.tamano)}</small></span>
        <button type="button" class="btn sec chico" data-acc="abrir">Abrir</button>${bo ? '<button type="button" class="btn peligro chico" data-acc="quitar">Quitar</button>' : ""}</li>`).join("")}</ul>` : ""}
      <div class="pie"><span>Por ${esc(e.autor_alias || "una cuenta borrada")} · ${cuando(e.creada)}</span>
        <span class="bts">${ed ? `<button type="button" class="btn fantasma chico" data-acc="fijar">${e.fijada ? "Desfijar" : "Fijar"}</button>
          <button type="button" class="btn fantasma chico" data-acc="ver">${e.visible ? "Ocultar" : "Mostrar"}</button>
          <button type="button" class="btn sec chico" data-acc="adjuntar">Adjuntar</button>
          <button type="button" class="btn sec chico" data-acc="editar">Editar</button>` : ""}
        ${bo ? '<button type="button" class="btn peligro chico" data-acc="borrar">Borrar</button>' : ""}</span></div>
    </article>`;
  }

  async function abrirArchivo(s, e, id) {
    if (s.visibilidad === "publica" && e.visible) { window.open(BASE + "/archivo/" + id, "_blank", "noopener"); return; }
    const r = await api("/api/archivos/enlace?id=" + encodeURIComponent(id));
    location.href = BASE + r.url; // se descarga; el enlace caduca en 5 minutos
  }

  // Nombre con el que se guarda el archivo: corto, sin acentos ni símbolos y con su extensión.
  // (Los nombres larguísimos de Drive o WhatsApp perdían la extensión y el servidor los rechazaba.)
  const EXT_MIME = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
  function nombreSeguro(original, titulo) {
    const m = String(original || "").match(/\.([a-z0-9]{2,5})$/i);
    const ext = (m ? m[1] : "").toLowerCase();
    const baseOriginal = m ? original.slice(0, -m[0].length) : String(original || "");
    const base = norm(titulo || baseOriginal).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "") || "documento";
    return ext ? `${base}.${ext}` : base;
  }
  const nombreDe = (file, titulo) => {
    let n = nombreSeguro(file.name, titulo);
    if (!/\.[a-z0-9]{2,5}$/.test(n) && EXT_MIME[file.type]) n += "." + EXT_MIME[file.type];
    return n;
  };

  // Vuelve a dibujar las fotos en un lienzo: el archivo nuevo ya no trae EXIF
  // (ubicación, cámara, fecha). Con "lado" se reduce si es más grande.
  async function limpiarImagen(f, lado) {
    const tipo = { "image/jpeg": "image/jpeg", "image/png": "image/png", "image/webp": "image/webp" }[f.type];
    if (!tipo || typeof createImageBitmap !== "function") return f;
    const bm = await createImageBitmap(f, { imageOrientation: "from-image" });
    const k = lado ? Math.min(1, lado / Math.max(bm.width, bm.height)) : 1;
    const cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
    cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height); if (bm.close) bm.close();
    const blob = await new Promise((ok) => cv.toBlob(ok, tipo, 0.9));
    if (!blob) throw new Error("No se pudo preparar la imagen " + f.name + ".");
    return new File([blob], f.name, { type: tipo });
  }

  // Zona para arrastrar o elegir archivos.
  function zonaArchivos(raiz) {
    const zona = $(".zona", raiz), inp = $("input[type=file]", zona), ul = $(".elegidos", raiz);
    let lista = [];
    const pintar = () => { ul.innerHTML = lista.map((f, i) => `<li data-i="${i}"><span class="n">${esc(f.name)} <small>${peso(f.size)}</small></span><progress max="1" value="0" hidden></progress><button type="button" class="btn fantasma chico" data-q aria-label="Quitar ${esc(f.name)}">✕</button></li>`).join(""); };
    const agregar = (fs) => { lista = lista.concat([...fs]); pintar(); };
    inp.onchange = () => { agregar(inp.files); inp.value = ""; };
    zona.onclick = (e) => { if (e.target !== inp) inp.click(); };
    zona.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inp.click(); } };
    ["dragenter", "dragover"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.add("sobre"); }));
    ["dragleave", "drop"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.remove("sobre"); }));
    zona.addEventListener("drop", (e) => agregar(e.dataTransfer.files));
    ul.onclick = (e) => { const b = e.target.closest("[data-q]"); if (b) { lista.splice(+b.closest("li").dataset.i, 1); pintar(); } };
    return {
      archivos: () => lista,
      async subirA(entradaId) {
        let n = 0;
        for (let i = 0; i < lista.length; i++) {
          const li = $(`li[data-i="${i}"]`, ul), barra = $("progress", li); barra.hidden = false; $("[data-q]", li).hidden = true;
          const f = await limpiarImagen(lista[i]);
          await subir(`/api/archivos?entrada=${encodeURIComponent(entradaId)}&nombre=${encodeURIComponent(nombreDe(lista[i]))}`, f, (x) => (barra.value = x));
          barra.value = 1; li.classList.add("hecho"); n++;
        }
        return n;
      },
    };
  }
  const htmlZona = () => `<label>Archivos <span class="opc">(opcional)</span></label>
    <div class="zona" tabindex="0" role="button" aria-label="Elegir archivos"><input type="file" multiple accept="${ACEPTA}" tabindex="-1">
      <b>Arrastra aquí los archivos</b> o haz clic para elegirlos<br><small>PDF, imágenes, Office, texto, audio, video o ZIP · hasta 25 MB cada uno</small></div>
    <ul class="elegidos"></ul>
    <p class="ayuda">Las fotos se limpian en tu navegador antes de subirse (sin ubicación ni datos de la cámara). Los PDF y documentos de Office se suben tal cual: revisa que sus propiedades no lleven tu nombre.</p>`;

  function formEntrada(s, e) {
    const tipos = s.tipos || [], agenda = s.formato === "agenda", nuevo = !e;
    e = e || { titulo: "", fecha: hoy(), hora: "", lugar: "", tipo: tipos[0] || "", de: "", texto: "", enlace: "", visible: 1, fijada: 0 };
    abrirDialogo(`<form id="f-ent">${cabDlg(nuevo ? (agenda ? "Nueva actividad" : "Nueva entrada") + " · " + esc(s.nombre) : "Editar")}
      <label for="et">${agenda ? "Nombre de la actividad" : "Título"}</label><input id="et" type="text" maxlength="200" required value="${esc(e.titulo)}">
      <div class="${agenda ? "fila3" : "fila"}"><div><label for="ef">${agenda ? "Fecha" : "Fecha del documento"}</label><input id="ef" type="date" required value="${esc(e.fecha)}"></div>
        ${agenda ? `<div><label for="eh">Hora <span class="opc">(opcional)</span></label><input id="eh" type="time" value="${esc(e.hora)}"></div>` : ""}
        <div><label for="ety">Tipo</label>${tipos.length ? `<select id="ety">${tipos.map((t) => `<option${t === e.tipo ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>` : `<input id="ety" type="text" maxlength="40" value="${esc(e.tipo)}">`}</div></div>
      ${agenda ? `<label for="el">Lugar <span class="opc">(opcional)</span></label><input id="el" type="text" maxlength="160" value="${esc(e.lugar)}" placeholder="Por ejemplo: Explanada de la Unidad, en línea">` : ""}
      <label for="ed">Quién ${agenda ? "convoca" : "lo emite"} <span class="opc">(opcional)</span></label><input id="ed" type="text" maxlength="120" value="${esc(e.de)}" placeholder="Por ejemplo: Asamblea de Lerma, Rectoría de Unidad">
      <p class="ayuda">Nombra instancias por su cargo o nombre colectivo, no a personas.</p>
      <label for="ex">${agenda ? "Detalles" : "Texto"} <span class="opc">(opcional)</span></label><textarea id="ex" maxlength="30000">${esc(e.texto)}</textarea>
      <label for="en">Enlace <span class="opc">(opcional: transmisión, formulario, mapa, nota)</span></label><input id="en" type="url" maxlength="500" value="${esc(e.enlace)}" placeholder="https://…">
      ${nuevo ? htmlZona() : ""}
      <label class="chk"><input id="efj" type="checkbox"${e.fijada ? " checked" : ""}> Fijar hasta arriba de la sección</label>
      <label class="chk"><input id="ev" type="checkbox"${e.visible ? " checked" : ""}> ${s.visibilidad === "publica" ? "Visible en la página pública" : "Visible para las cuentas con permiso"}</label>
      <div class="pie-dlg"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button type="submit" class="btn">${nuevo ? (s.visibilidad === "publica" ? "Publicar" : "Guardar") : "Guardar cambios"}</button></div>
    </form>`, (f) => {
      const zona = nuevo ? zonaArchivos(f) : null;
      f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
        const c = { titulo: $("#et", f).value.trim(), fecha: $("#ef", f).value, tipo: $("#ety", f).value.trim(), de: $("#ed", f).value.trim(), texto: $("#ex", f).value,
          enlace: $("#en", f).value.trim(), visible: $("#ev", f).checked, fijada: $("#efj", f).checked };
        if (agenda) { c.hora = $("#eh", f).value; c.lugar = $("#el", f).value.trim(); }
        if (nuevo) {
          const r = await api("/api/entradas", { cuerpo: { seccion: s.id, ...c } });
          let n = 0;
          try { n = await zona.subirA(r.id); }
          catch (err) { dlg.close(); aviso("Se guardó, pero un archivo no se subió: " + err.message, true); recargar(); return; }
          aviso(s.visibilidad === "publica" && c.visible ? `Publicado${n ? ` con ${n} archivo${n > 1 ? "s" : ""}` : ""}.` : "Guardado.");
        } else {
          await api("/api/entradas/editar", { cuerpo: { id: e.id, ...c } });
          aviso("Cambios guardados.");
        }
        dlg.close(); recargar();
      }); };
    });
  }

  function formAdjuntar(s, e) {
    abrirDialogo(`<form id="f-adj">${cabDlg("Adjuntar a «" + esc(e.titulo) + "»")}${htmlZona()}
      <div class="pie-dlg"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button type="submit" class="btn">Subir</button></div></form>`, (f) => {
      const zona = zonaArchivos(f);
      f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
        if (!zona.archivos().length) throw new Error("Elige al menos un archivo.");
        const n = await zona.subirA(e.id);
        aviso(`${n} archivo${n > 1 ? "s" : ""} subido${n > 1 ? "s" : ""}.`); dlg.close(); recargar();
      }); };
    });
  }

  /* ---------- Subir documentos: varios a la vez, con ficha sugerida ---------- */

  const EMISORES_COMUNES = ["Colegio Académico de la UAM", "Consejo Académico de la Unidad Lerma", "Rectoría General", "Rectoría de la Unidad Lerma", "Secretaría General", "Asamblea de Lerma"];
  let lectorListo = null;
  function cargarLector() {
    if (window.LectorDocs) return Promise.resolve();
    return lectorListo || (lectorListo = new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = "lector.js"; sc.onload = ok; sc.onerror = () => { lectorListo = null; mal(new Error("No se pudo cargar el lector de PDF.")); }; document.head.appendChild(sc); }));
  }

  async function vistaSubir(cont, v) {
    const secs = secciones.filter((x) => x.mis_permisos.subir && x.formato !== "agenda");
    if (!secs.length) { cont.innerHTML = '<div class="vacio"><b>No tienes permiso para subir documentos</b>Pide a la administración permiso de «Subir y publicar» en alguna sección.</div>'; return; }
    let sec = secs.find((x) => x.id === v.id) || secs.find((x) => x.id === "documentos") || secs[0];
    let existentes = [];
    const fichas = [];
    let sig = 0;
    cargarLector().catch(() => {});

    cont.innerHTML = `<div class="cabeza"><div><h1>Subir documentos</h1>
        <p class="lede">Elige uno o varios archivos. El panel lee cada PDF y te propone título, fecha, tipo, quién lo emite y una descripción. Revisa, corrige lo que haga falta y publica todo de una vez.</p></div></div>
      <div class="caja acento">
        <label for="s-sec" style="margin-top:0">¿En qué sección van?</label>
        <select id="s-sec">${secs.map((x) => `<option value="${esc(x.id)}"${x.id === sec.id ? " selected" : ""}>${esc(x.nombre)} · ${x.visibilidad === "publica" ? "pública" : "interna"}</option>`).join("")}</select>
        <p class="ayuda" id="s-nota"></p>
        <div class="zona zona-grande" tabindex="0" role="button" aria-label="Elegir archivos"><input type="file" multiple accept="${ACEPTA}" tabindex="-1">
          <b>Toca aquí para elegir los archivos</b> o arrástralos<br><small>Puedes elegir varios. PDF, imágenes, Office, texto, audio, video o ZIP · hasta 25 MB cada uno</small></div>
      </div>
      <datalist id="emisores"></datalist>
      <div id="fichas" class="fichas"></div>
      <div class="barra-publicar" id="barra" hidden><span id="b-cuenta"></span><button type="button" class="btn sec" id="b-limpiar">Quitar todo</button><button type="button" class="btn" id="b-publicar">Publicar</button></div>`;

    const selSec = $("#s-sec"), zona = $(".zona", cont), inp = $("input[type=file]", zona), caja = $("#fichas");
    async function cambiarSeccion() {
      sec = secs.find((x) => x.id === selSec.value);
      $("#s-nota").innerHTML = sec.visibilidad === "publica" ? "Lo que publiques aquí <b>se verá de inmediato</b> en meuami.org/lerma." : "Sección interna: no sale en la página pública.";
      try { existentes = await api("/api/entradas?seccion=" + encodeURIComponent(sec.id)); } catch (e) { existentes = []; }
      const des = [...new Set(existentes.map((e) => e.de).filter(Boolean).concat(EMISORES_COMUNES))];
      $("#emisores").innerHTML = des.map((d) => `<option value="${esc(d)}">`).join("");
      fichas.filter((f) => f.estado !== "hecha").forEach((f) => { if (f.lineas) f.s.tipo = LectorDocs.sugerir(f.lineas, f.file.name, sec.tipos).tipo; pintarFicha(f); });
    }
    selSec.onchange = cambiarSeccion;
    await cambiarSeccion();

    const agregar = (lista) => { [...lista].forEach((file) => { const f = { id: ++sig, file, estado: "leyendo", s: { titulo: "", fecha: hoy(), tipo: (sec.tipos || [])[0] || "", de: "", descripcion: "", revisar: [] }, fijada: false, visible: true }; fichas.push(f); pintarFicha(f); leer(f); }); barra(); };
    inp.onchange = () => { agregar(inp.files); inp.value = ""; };
    zona.onclick = (e) => { if (e.target !== inp) inp.click(); };
    zona.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inp.click(); } };
    ["dragenter", "dragover"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.add("sobre"); }));
    ["dragleave", "drop"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.remove("sobre"); }));
    zona.addEventListener("drop", (e) => agregar(e.dataTransfer.files));

    async function leer(f) {
      try {
        await cargarLector();
        if (/\.pdf$/i.test(f.file.name) || f.file.type === "application/pdf") {
          const { lineas, paginas } = await LectorDocs.lineasPDF(new Uint8Array(await f.file.arrayBuffer()), { paginas: 4 });
          f.lineas = lineas; f.paginas = paginas;
          f.s = LectorDocs.sugerir(lineas, f.file.name, sec.tipos);
          if (!lineas.length) f.s.revisar.push("El PDF no trae texto (parece escaneado): escribe la ficha a mano.");
        } else f.s = LectorDocs.sugerir([], f.file.name, sec.tipos);
      } catch (e) {
        f.s.titulo = f.file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ");
        f.s.revisar = ["No pude leer el archivo para sugerir la ficha: llénala a mano."];
      }
      if (!f.s.fecha) f.s.fecha = hoy();
      f.estado = "lista"; pintarFicha(f); barra();
    }

    function duplicado(f) {
      const t = norm(f.s.titulo); if (!t) return null;
      return existentes.find((e) => norm(e.titulo) === t) || null;
    }

    function pintarFicha(f) {
      let el = $(`.ficha[data-f="${f.id}"]`, caja);
      if (!el) { el = document.createElement("article"); el.className = "ficha"; el.dataset.f = f.id; caja.appendChild(el); }
      el.className = "ficha " + f.estado;
      if (f.estado === "hecha") {
        el.innerHTML = `<div class="ficha-cab"><span class="estado ok">Publicada</span><b>${esc(f.s.titulo)}</b></div>
          <p class="ayuda" style="margin:6px 0 0">${esc(nombreDe(f.file, f.s.titulo))} · ${esc(sec.nombre)}${f.visible ? "" : " · oculta"}</p>`;
        return;
      }
      const dup = duplicado(f), tipos = sec.tipos || [];
      el.innerHTML = `<div class="ficha-cab"><span class="estado">${{ leyendo: "Leyendo…", lista: "Lista para revisar", subiendo: "Subiendo…", error: "No se publicó" }[f.estado]}</span>
          <span class="arch" title="${esc(f.file.name)}">${esc(f.file.name.length > 60 ? f.file.name.slice(0, 40) + "…" + f.file.name.slice(-12) : f.file.name)} <small>${peso(f.file.size)}${f.paginas ? ` · ${f.paginas} pág.` : ""}</small></span>
          ${f.estado === "subiendo" ? "" : '<button type="button" class="btn fantasma chico" data-q aria-label="Quitar este archivo">Quitar</button>'}</div>
        ${f.estado === "leyendo" ? '<p class="ayuda">Leyendo el documento para proponer la ficha…</p>' : `
        ${f.error ? `<div class="error" style="margin-top:8px">${esc(f.error)}</div>` : ""}
        ${(f.s.revisar || []).length || dup ? `<ul class="revisar">${(f.s.revisar || []).map((r) => `<li>${esc(r)}</li>`).join("")}${dup ? `<li>Ya hay una entrada con este título en ${esc(sec.nombre)} (${fechaBonita(dup.fecha)}${dup.visible ? "" : ", oculta"}). Revisa que no la dupliques.</li>` : ""}</ul>` : ""}
        <label for="t${f.id}">Título</label><input id="t${f.id}" data-c="titulo" type="text" maxlength="200" required value="${esc(f.s.titulo)}">
        <div class="fila3"><div><label for="d${f.id}">Fecha</label><input id="d${f.id}" data-c="fecha" type="date" required value="${esc(f.s.fecha)}"></div>
          <div><label for="y${f.id}">Tipo</label>${tipos.length ? `<select id="y${f.id}" data-c="tipo">${tipos.map((t) => `<option${t === f.s.tipo ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>` : `<input id="y${f.id}" data-c="tipo" type="text" maxlength="40" value="${esc(f.s.tipo)}">`}</div>
          <div><label for="e${f.id}">Quién lo emite</label><input id="e${f.id}" data-c="de" type="text" maxlength="120" list="emisores" value="${esc(f.s.de)}" placeholder="Cargo o instancia"></div></div>
        <label for="x${f.id}">Descripción <span class="opc" data-cuenta>${(f.s.descripcion || "").length} caracteres</span></label>
        <textarea id="x${f.id}" data-c="descripcion" maxlength="30000" placeholder="De qué trata, qué se acordó, a quién le sirve.">${esc(f.s.descripcion)}</textarea>
        ${f.lineas && f.lineas.length ? '<p class="ayuda">La descripción es una propuesta sacada del propio documento: léela y ajústala. <button type="button" class="btn fantasma chico" data-resugerir>Volver a proponer</button></p>' : ""}
        <div class="acciones" style="margin-top:8px"><label class="chk" style="margin:0"><input type="checkbox" data-c="fijada"${f.fijada ? " checked" : ""}> Fijar hasta arriba</label>
          <label class="chk" style="margin:0"><input type="checkbox" data-c="visible"${f.visible ? " checked" : ""}> ${sec.visibilidad === "publica" ? "Visible en la página" : "Visible para las cuentas con permiso"}</label></div>`}
        ${f.estado === "subiendo" ? '<progress max="1" value="0" class="prog"></progress>' : ""}`;
    }

    caja.addEventListener("input", (e) => {
      const el = e.target.closest("[data-c]"); if (!el) return;
      const f = fichas.find((x) => x.id === +e.target.closest(".ficha").dataset.f);
      const c = el.dataset.c;
      if (c === "fijada" || c === "visible") f[c] = el.checked; else f.s[c] = el.value;
      if (c === "descripcion") { const k = $("[data-cuenta]", el.closest(".ficha")); if (k) k.textContent = el.value.length + " caracteres"; }
    });
    caja.addEventListener("change", (e) => { if (e.target.dataset.c === "titulo") pintarFicha(fichas.find((x) => x.id === +e.target.closest(".ficha").dataset.f)); });
    caja.addEventListener("click", (e) => {
      const fe = e.target.closest(".ficha"); if (!fe) return;
      const i = fichas.findIndex((x) => x.id === +fe.dataset.f);
      if (e.target.closest("[data-q]")) { fichas.splice(i, 1); fe.remove(); barra(); }
      else if (e.target.closest("[data-resugerir]")) { const f = fichas[i]; const n = LectorDocs.sugerir(f.lineas, f.file.name, sec.tipos); f.s.descripcion = n.descripcion; pintarFicha(f); }
    });

    function barra() {
      const pend = fichas.filter((f) => f.estado === "lista" || f.estado === "error").length, leyendo = fichas.some((f) => f.estado === "leyendo");
      $("#barra").hidden = !fichas.length;
      $("#b-cuenta").textContent = pend ? `${pend} por publicar` : (fichas.length ? "Todo publicado" : "");
      const b = $("#b-publicar"); b.disabled = !pend || leyendo; b.textContent = leyendo ? "Leyendo…" : (pend > 1 ? `Publicar los ${pend}` : "Publicar");
    }
    $("#b-limpiar").onclick = () => { if (fichas.some((f) => f.estado === "subiendo")) return; fichas.length = 0; caja.innerHTML = ""; barra(); };
    $("#b-publicar").onclick = async () => {
      const pend = fichas.filter((f) => f.estado === "lista" || f.estado === "error");
      for (const f of pend) {
        if (!f.s.titulo.trim()) { f.estado = "error"; f.error = "Falta el título."; pintarFicha(f); continue; }
        f.estado = "subiendo"; f.error = ""; pintarFicha(f); barra();
        const barraF = $(`.ficha[data-f="${f.id}"] .prog`, caja);
        const c = { titulo: f.s.titulo.trim(), fecha: f.s.fecha || hoy(), tipo: (f.s.tipo || "").trim(), de: (f.s.de || "").trim(), texto: f.s.descripcion || "", visible: f.visible, fijada: f.fijada };
        try {
          if (!f.entrada) f.entrada = (await api("/api/entradas", { cuerpo: { seccion: sec.id, ...c } })).id;
          else await api("/api/entradas/editar", { cuerpo: { id: f.entrada, ...c } });
          const arch = await limpiarImagen(f.file);
          await subir(`/api/archivos?entrada=${encodeURIComponent(f.entrada)}&nombre=${encodeURIComponent(nombreDe(f.file, c.titulo))}`, arch, (x) => { if (barraF) barraF.value = x; });
          f.estado = "hecha";
        } catch (err) { f.estado = "error"; f.error = (f.entrada ? "La ficha se guardó pero el archivo no subió: " : "") + err.message + " Toca «Publicar» para reintentar."; }
        pintarFicha(f); barra();
      }
      const hechas = fichas.filter((f) => f.estado === "hecha").length, fallas = fichas.filter((f) => f.estado === "error").length;
      if (fallas) aviso(`${fallas} no se publicaron. Revisa el mensaje en cada una y vuelve a intentar.`, true);
      else if (hechas) {
        aviso(hechas === 1 ? "Publicado." : `${hechas} documentos publicados.`);
        caja.insertAdjacentHTML("beforeend", `<div class="nota" style="margin-top:14px">Listo. ${sec.visibilidad === "publica" ? `<a href="../#${esc(sec.id)}" target="_blank" rel="noopener">Ver en el sitio ↗</a> · ` : ""}<button type="button" class="btn fantasma chico" id="b-ir-sec">Ir a ${esc(sec.nombre)}</button></div>`);
        $("#b-ir-sec").onclick = () => cargar({ tipo: "seccion", id: sec.id });
        secciones = (await api("/api/inicio").catch(() => ({ secciones }))).secciones || secciones;
      }
    };
  }

  /* ---------- Administración: portada (aviso y carrusel) ---------- */

  const PREDETERMINADAS = [
    { tipo: "logo", imagen: "lerma-en-dialogo.png", alt: "Lerma en diálogo. Comunidad universitaria en reflexión, deliberación y acuerdos", enlace: "https://www.ler.uam.mx/UAML/tableroinformativo/", boton: "Ir al tablero informativo", color: "magenta" },
    { tipo: "logo", imagen: "enterate.png", alt: "¡Entérate! ¿Qué sucede en la UAM?", enlace: "https://comunicacion.uam.mx/enterate/", boton: "Ir a ¡Entérate!", color: "azul" },
    { tipo: "logo", imagen: "logo-paro.png", alt: "En el marco del Paro Estudiantil UAM 2026-2027, con los logotipos de las cinco unidades", color: "azul" },
    { tipo: "foto", imagen: "hero.jpg", alt: "Edificio de la Unidad Lerma de la UAM con el letrero «soy uam» al frente", etiqueta: "Paro estudiantil UAM 2026-2027", titulo: "Lerma", texto: "Agenda, comunicados y documentos, publicados completos y en un solo lugar.", color: "magenta" },
  ];
  let versionImg = Date.now();
  const srcDiapo = (d) => d.subida ? `${BASE}/imagen/${d.id}?v=${versionImg}` : (d.imagen ? "../" + d.imagen : "");

  async function vistaPortada(cont) {
    const [pub, diapos] = await Promise.all([api("/api/publico"), api("/api/diapositivas")]);
    const a = pub.aviso || null;
    cont.innerHTML = `<div class="cabeza"><div><h1>Portada</h1><p class="lede">Lo primero que se ve en meuami.org/lerma: un aviso destacado arriba y el carrusel de inicio.</p></div></div>
      <form class="caja acento" id="f-aviso"><h2>Aviso destacado</h2>
        <p class="ayuda" style="margin-top:-4px">Una franja arriba de todo el sitio, para lo urgente: una asamblea hoy, un cambio de sede, una convocatoria.</p>
        <label for="at">Texto del aviso <span class="opc">(vacío = sin aviso)</span></label><input id="at" type="text" maxlength="300" value="${esc(a ? a.texto : "")}" placeholder="Por ejemplo: Asamblea general hoy a las 16:30 en la explanada">
        <div class="fila"><div><label for="ae">Enlace <span class="opc">(opcional)</span></label><input id="ae" type="url" value="${esc(a ? a.enlace : "")}" placeholder="https://…"></div>
          <div><label for="ab">Texto del botón</label><input id="ab" type="text" maxlength="40" value="${esc(a ? a.boton : "")}" placeholder="Ver más"></div></div>
        <div class="fila"><div><label>Tono</label><div class="opciones">
            <label class="opcion"><input type="radio" name="atono" value="info"${!a || a.tono !== "urgente" ? " checked" : ""}><span><b>Informativo</b><small>Franja ciruela</small></span></label>
            <label class="opcion"><input type="radio" name="atono" value="urgente"${a && a.tono === "urgente" ? " checked" : ""}><span><b>Urgente</b><small>Magenta, con punto que parpadea</small></span></label></div></div>
          <div><label for="ah">Se quita solo después del <span class="opc">(opcional)</span></label><input id="ah" type="date" value="${esc(a ? a.hasta : "")}"></div></div>
        <div class="vista-aviso" id="av-prev"></div>
        <div class="acciones"><button type="submit" class="btn">Guardar aviso</button>${a ? '<button type="button" class="btn peligro" id="b-quitar-aviso">Quitar aviso</button>' : ""}</div>
      </form>
      <div class="caja acento"><div class="cabeza" style="margin-bottom:8px"><div><h2>Carrusel de inicio</h2>
        <p class="ayuda" style="margin-top:-4px">Avanza solo cada 6.5 segundos. Hasta 12 diapositivas; las pausadas no se muestran.</p></div>
        ${diapos.length && diapos.length < 12 ? '<button type="button" class="btn" id="b-ndiapo">+ Nueva diapositiva</button>' : ""}</div>
        <div id="diapos"></div></div>`;
    const fa = $("#f-aviso");
    const previa = () => {
      const t = $("#at", fa).value.trim(), urg = $("input[name=atono]:checked", fa).value === "urgente";
      $("#av-prev").innerHTML = t ? `<div class="aviso-top${urg ? " urgente" : ""}"><div class="w"><p>${esc(t)}</p>${$("#ae", fa).value.trim() ? `<span class="btn chico" style="background:#fff;color:var(--ciruela);border-radius:999px">${esc($("#ab", fa).value.trim() || "Ver más")} →</span>` : ""}</div></div>` : "";
    };
    fa.oninput = previa; fa.onchange = previa; previa();
    fa.onsubmit = (ev) => { ev.preventDefault(); enviar(fa, async () => {
      const t = $("#at", fa).value.trim();
      await api("/api/aviso", { cuerpo: { texto: t, enlace: $("#ae", fa).value.trim(), boton: $("#ab", fa).value.trim(), tono: $("input[name=atono]:checked", fa).value, hasta: $("#ah", fa).value } });
      aviso(t ? "Aviso publicado." : "Aviso quitado."); ir(vista);
    }); };
    if (a) $("#b-quitar-aviso").onclick = async () => { try { await api("/api/aviso", { cuerpo: { texto: "" } }); aviso("Aviso quitado."); ir(vista); } catch (e) { aviso(e.message, true); } };

    const caja = $("#diapos");
    if (!diapos.length) {
      caja.innerHTML = `<div class="vacio"><b>Se está mostrando el carrusel predeterminado</b>Lerma en diálogo, ¡Entérate!, el logo del paro y la foto de la Unidad.
        <div class="acciones" style="justify-content:center"><button type="button" class="btn" id="b-importar">Pasarlas aquí para editarlas</button></div></div>`;
      $("#b-importar").onclick = async (ev) => {
        ev.target.disabled = true;
        try { for (const d of PREDETERMINADAS) await api("/api/diapositivas", { cuerpo: d }); aviso("Listo: ya puedes editar el carrusel."); ir(vista); }
        catch (e) { aviso(e.message, true); ev.target.disabled = false; }
      };
      return;
    }
    caja.innerHTML = `<div class="diapos">${diapos.map((d, i) => { const src = srcDiapo(d);
      return `<div class="diapo${d.activa ? "" : " pausada"}" data-id="${esc(d.id)}">
        <div class="mini${d.tipo === "foto" ? " foto" : ""}" style="${src ? `background-image:url('${esc(src)}')` : ""}">${src ? "" : "sin imagen"}</div>
        <div class="d"><b>${i + 1}. ${esc(d.titulo || d.alt)}</b><small>${d.tipo === "foto" ? "Foto con texto" : "Imagen o logo"}${d.activa ? "" : " · pausada"}${d.enlace ? " · lleva a " + esc(d.enlace.replace(/^https:\/\//, "").slice(0, 50)) : ""}</small></div>
        <div class="bts"><button type="button" class="btn fantasma chico" data-acc="sube" aria-label="Subir"${i === 0 ? " disabled" : ""}>↑</button><button type="button" class="btn fantasma chico" data-acc="baja" aria-label="Bajar"${i === diapos.length - 1 ? " disabled" : ""}>↓</button>
          <button type="button" class="btn fantasma chico" data-acc="activa">${d.activa ? "Pausar" : "Activar"}</button><button type="button" class="btn sec chico" data-acc="editar">Editar</button><button type="button" class="btn peligro chico" data-acc="borrar">Borrar</button></div></div>`; }).join("")}</div>`;
    caja.onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const i = diapos.findIndex((x) => x.id === b.closest(".diapo").dataset.id), d = diapos[i];
      try {
        if (b.dataset.acc === "editar") return formDiapo(d);
        if (b.dataset.acc === "sube" || b.dataset.acc === "baja") {
          const ids = diapos.map((x) => x.id), j = i + (b.dataset.acc === "sube" ? -1 : 1);
          [ids[i], ids[j]] = [ids[j], ids[i]];
          await api("/api/diapositivas/orden", { cuerpo: { ids } });
        } else if (b.dataset.acc === "activa") await api("/api/diapositivas/editar", { cuerpo: { id: d.id, activa: !d.activa } });
        else if (b.dataset.acc === "borrar") { if (!confirm("¿Borrar esta diapositiva?")) return; await api("/api/diapositivas/borrar", { cuerpo: { id: d.id } }); aviso("Diapositiva borrada."); }
        ir(vista);
      } catch (e) { aviso(e.message, true); }
    };
    if ($("#b-ndiapo")) $("#b-ndiapo").onclick = () => formDiapo(null);
  }

  function formDiapo(d) {
    const nueva = !d;
    d = d || { tipo: "logo", imagen: "", subida: false, alt: "", titulo: "", texto: "", etiqueta: "", enlace: "", boton: "", color: "magenta", activa: true };
    const src = srcDiapo(d);
    abrirDialogo(`<form id="f-diapo">${cabDlg(nueva ? "Nueva diapositiva" : "Editar diapositiva")}
      <label>Tipo</label><div class="opciones">
        <label class="opcion"><input type="radio" name="dt" value="logo"${d.tipo !== "foto" ? " checked" : ""}><span><b>Imagen o logo</b><small>Centrada sobre fondo claro: carteles, logos, invitaciones.</small></span></label>
        <label class="opcion"><input type="radio" name="dt" value="foto"${d.tipo === "foto" ? " checked" : ""}><span><b>Foto con texto</b><small>Foto a todo lo ancho con título encima.</small></span></label></div>
      <label>Imagen</label>
      <div class="zona" tabindex="0" role="button" aria-label="Elegir imagen"><input type="file" accept=".png,.jpg,.jpeg,.webp" tabindex="-1"><b>Arrastra la imagen</b> o haz clic para elegirla<br><small>PNG, JPG o WEBP. Se limpia y se ajusta en tu navegador.</small></div>
      <ul class="elegidos"></ul>
      <img class="previa-img" id="dprev" ${src ? `src="${esc(src)}" alt="Imagen actual"` : 'alt="" hidden'}>
      <label for="dalt">Descripción de la imagen</label><input id="dalt" type="text" maxlength="300" required value="${esc(d.alt)}" placeholder="Qué se ve o qué dice la imagen">
      <p class="ayuda">La leen los lectores de pantalla. Si la imagen tiene texto, escríbelo aquí.</p>
      <div class="fila"><div><label for="dti">Título <span class="opc">(opcional)</span></label><input id="dti" type="text" maxlength="120" value="${esc(d.titulo)}"></div>
        <div><label for="det">Etiqueta pequeña <span class="opc">(opcional)</span></label><input id="det" type="text" maxlength="60" value="${esc(d.etiqueta)}" placeholder="Paro estudiantil UAM 2026-2027"></div></div>
      <div id="dtx-c"><label for="dtx">Texto bajo el título <span class="opc">(solo en foto)</span></label><input id="dtx" type="text" maxlength="300" value="${esc(d.texto)}"></div>
      <div class="fila"><div><label for="den">Al hacer clic lleva a <span class="opc">(opcional)</span></label><input id="den" type="url" value="${esc(d.enlace)}" placeholder="https://…"></div>
        <div><label for="dbo">Texto del botón</label><input id="dbo" type="text" maxlength="40" value="${esc(d.boton)}" placeholder="Ir al sitio"></div></div>
      <label>Color del botón y del fondo</label>
      <div class="colores">${Object.entries(COLORES).map(([k, c]) => `<label title="${k}"><input type="radio" name="dc" value="${k}"${d.color === k ? " checked" : ""} aria-label="${k}"><span style="background:${c}"></span></label>`).join("")}</div>
      <label class="chk"><input id="dac" type="checkbox"${d.activa ? " checked" : ""}> Mostrar en el carrusel</label>
      <div class="pie-dlg"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button type="submit" class="btn">${nueva ? "Crear" : "Guardar"}</button></div>
    </form>`, (f) => {
      const zona = $(".zona", f), inp = $("input[type=file]", zona), ul = $(".elegidos", f), prev = $("#dprev", f);
      let img = null;
      const elegir = async (fl) => {
        if (!fl) return;
        if (!/^image\/(png|jpeg|webp)$/.test(fl.type)) { aviso("La imagen debe ser PNG, JPG o WEBP.", true); return; }
        try { img = await limpiarImagen(fl, 2400); } catch (e) { aviso(e.message, true); return; }
        ul.innerHTML = `<li><span class="n">${esc(fl.name)} <small>${peso(img.size)}, lista para subir</small></span></li>`;
        prev.src = URL.createObjectURL(img); prev.alt = "Imagen nueva"; prev.hidden = false;
      };
      inp.onchange = () => elegir(inp.files[0]);
      zona.onclick = (e) => { if (e.target !== inp) inp.click(); };
      zona.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inp.click(); } };
      ["dragenter", "dragover"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.add("sobre"); }));
      ["dragleave", "drop"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.remove("sobre"); }));
      zona.addEventListener("drop", (e) => elegir(e.dataTransfer.files[0]));
      const tipoTx = () => { $("#dtx-c", f).hidden = $("input[name=dt]:checked", f).value !== "foto"; };
      $$("input[name=dt]", f).forEach((r) => (r.onchange = tipoTx)); tipoTx();
      f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
        if (nueva && !img) throw new Error("Elige una imagen.");
        const c = { tipo: $("input[name=dt]:checked", f).value, alt: $("#dalt", f).value.trim(), titulo: $("#dti", f).value.trim(), etiqueta: $("#det", f).value.trim(),
          texto: $("#dtx", f).value.trim(), enlace: $("#den", f).value.trim(), boton: $("#dbo", f).value.trim(), color: ($("input[name=dc]:checked", f) || {}).value || "magenta", activa: $("#dac", f).checked };
        let id = d.id;
        if (nueva) id = (await api("/api/diapositivas", { cuerpo: c })).id;
        else await api("/api/diapositivas/editar", { cuerpo: { id, ...c } });
        if (img) {
          try { await subir(`/api/diapositivas/imagen?id=${encodeURIComponent(id)}&nombre=${encodeURIComponent(img.name)}`, img); versionImg = Date.now(); }
          catch (e) { if (nueva) await api("/api/diapositivas/borrar", { cuerpo: { id } }).catch(() => {}); throw e; }
        }
        aviso(nueva ? "Diapositiva creada." : "Diapositiva guardada."); dlg.close(); ir(vista);
      }); };
    });
  }

  /* ---------- Administración: secciones ---------- */

  async function vistaSecciones(cont) {
    const secs = await api("/api/secciones");
    cont.innerHTML = `<div class="cabeza"><div><h1>Secciones</h1>
      <p class="lede">Las <b>públicas</b> salen en meuami.org/lerma en este orden. Las <b>internas</b> nunca salen: solo las ven las cuentas con permiso.</p></div>
      <button type="button" class="btn" id="b-nsec">+ Nueva sección</button></div>
      <div class="caja desplaza"><table class="tabla"><thead><tr><th>Orden</th><th>Sección</th><th>Formato</th><th>Visibilidad</th><th class="c">Entradas</th><th></th></tr></thead><tbody>
      ${secs.map((s) => `<tr data-id="${esc(s.id)}"><td>${s.orden}</td><td><b>${esc(s.nombre)}</b><br><small class="ayuda">${esc((s.tipos || []).join(" · ") || "tipo libre")}</small></td>
        <td>${esc(FORMATOS[s.formato] ? FORMATOS[s.formato][0] : "Lista")}</td>
        <td><span class="et ${s.visibilidad === "publica" ? "" : "int"}">${s.visibilidad === "publica" ? "pública" : "interna"}</span></td><td class="c">${s.n}</td>
        <td style="text-align:right;white-space:nowrap"><button type="button" class="btn sec chico" data-acc="editar">Editar</button> <button type="button" class="btn peligro chico" data-acc="borrar">Borrar</button></td></tr>`).join("")}
      </tbody></table></div>`;
    $("#b-nsec").onclick = () => formSeccion(null);
    $("tbody", cont).onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const s = secs.find((x) => x.id === b.closest("tr").dataset.id);
      if (b.dataset.acc === "editar") return formSeccion(s);
      if (s.n > 0) return aviso(`«${s.nombre}» tiene ${s.n} entradas. Bórralas antes de borrar la sección.`, true);
      if (!confirm(`¿Borrar la sección «${s.nombre}»?`)) return;
      try { await api("/api/secciones/borrar", { cuerpo: { id: s.id } }); aviso("Sección borrada."); cargar({ tipo: "secciones" }); } catch (e) { aviso(e.message, true); }
    };
  }

  function formSeccion(s) {
    const nueva = !s;
    s = s || { nombre: "", descripcion: "", visibilidad: "interna", formato: "lista", tipos: [], orden: "" };
    abrirDialogo(`<form id="f-sec">${cabDlg(nueva ? "Nueva sección" : "Editar «" + esc(s.nombre) + "»")}
      <label for="sn">Nombre</label><input id="sn" type="text" maxlength="80" required value="${esc(s.nombre)}">
      <label for="sd">Descripción <span class="opc">(sale debajo del título)</span></label><textarea id="sd" maxlength="600" style="min-height:70px">${esc(s.descripcion)}</textarea>
      <label>Visibilidad</label><div class="opciones">
        <label class="opcion"><input type="radio" name="sv" value="publica"${s.visibilidad === "publica" ? " checked" : ""}><span><b>Pública</b><small>Sale en meuami.org/lerma.</small></span></label>
        <label class="opcion"><input type="radio" name="sv" value="interna"${s.visibilidad === "interna" ? " checked" : ""}><span><b>Interna</b><small>Solo cuentas con permiso. Nunca sale.</small></span></label></div>
      <label>Cómo se muestra</label><div class="opciones">${Object.entries(FORMATOS).map(([k, [t, dd]]) => `<label class="opcion"><input type="radio" name="sf" value="${k}"${(s.formato || "lista") === k ? " checked" : ""}><span><b>${t}</b><small>${dd}</small></span></label>`).join("")}</div>
      <div class="fila"><div><label for="st">Tipos de entrada</label><input id="st" type="text" value="${esc((s.tipos || []).join(", "))}" placeholder="Minuta, Oficio, Acuerdo">
        <p class="ayuda">Separados por comas. Sirven de filtro en la página. Vacío = tipo libre.</p></div>
        <div><label for="so">Orden</label><input id="so" type="number" min="0" max="999" value="${esc(s.orden)}"><p class="ayuda">Menor número, más arriba.</p></div></div>
      <div class="pie-dlg"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button type="submit" class="btn">${nueva ? "Crear sección" : "Guardar"}</button></div></form>`, (f) => {
      f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
        const vis = $("input[name=sv]:checked", f).value;
        if (!nueva && s.visibilidad === "interna" && vis === "publica" && !confirm(`Todo lo que hay en «${s.nombre}» (${s.n} entradas) pasará a verse en la página pública. ¿Seguir?`)) return;
        const c = { nombre: $("#sn", f).value.trim(), descripcion: $("#sd", f).value.trim(), visibilidad: vis, formato: $("input[name=sf]:checked", f).value, tipos: $("#st", f).value };
        if ($("#so", f).value !== "") c.orden = $("#so", f).value;
        if (nueva) await api("/api/secciones", { cuerpo: c }); else await api("/api/secciones/editar", { cuerpo: { id: s.id, ...c } });
        aviso(nueva ? "Sección creada. Da permisos en «Cuentas y permisos»." : "Sección guardada.");
        dlg.close(); await cargar({ tipo: "secciones" });
      }); };
    });
  }

  /* ---------- Administración: cuentas y permisos ---------- */

  function rejillaPermisos(secs, actuales, nombre) {
    return `<div class="desplaza"><table class="tabla"><thead><tr><th>Sección</th>${PERM.map(([, t]) => `<th class="c">${t}</th>`).join("")}</tr></thead><tbody>
      ${secs.map((s) => { const p = actuales[s.id] || {}; const pub = s.visibilidad === "publica";
        return `<tr><td>${esc(s.nombre)} <span class="et ${pub ? "" : "int"}">${pub ? "pública" : "interna"}</span></td>${PERM.map(([k, t]) =>
          k === "ver" && pub ? '<td class="c"><span class="ayuda">todos</span></td>'
          : `<td class="c"><input type="checkbox" name="${nombre}" data-s="${esc(s.id)}" data-k="${k}" aria-label="${esc(t + " en " + s.nombre)}"${p[k] ? " checked" : ""}></td>`).join("")}</tr>`; }).join("")}
      </tbody></table></div>
      <p class="ayuda"><b>Subir y publicar</b>: crear entradas y adjuntar archivos; también editar, fijar y borrar las propias. <b>Editar ajenas</b> y <b>Borrar ajenas</b>: sobre lo que subieron otras cuentas. Quien puede subir, editar o borrar, también puede ver.</p>`;
  }
  function leerPermisos(raiz, nombre, secs) {
    const out = {};
    for (const s of secs) out[s.id] = { ver: 0, subir: 0, editar: 0, borrar: 0 };
    $$(`input[name="${nombre}"]`, raiz).forEach((i) => { out[i.dataset.s][i.dataset.k] = i.checked ? 1 : 0; });
    return out;
  }
  const enlaceInvitacion = (t) => location.origin + location.pathname + "#invitacion=" + t;
  function mostrarEnlace(caja, t, texto) {
    caja.innerHTML = `<div class="nota" style="margin-top:14px"><b>${texto}</b> Sirve una sola vez y caduca en 72 horas. Mándalo por un canal privado, no en un grupo.
      <div class="enlace"><input type="text" readonly value="${esc(enlaceInvitacion(t))}" aria-label="Enlace"><button type="button" class="btn chico">Copiar</button></div></div>`;
    const inp = $("input", caja); inp.select();
    $("button", caja).onclick = async () => { try { await navigator.clipboard.writeText(inp.value); } catch (e) { inp.select(); document.execCommand("copy"); } aviso("Enlace copiado."); };
  }

  async function vistaCuentas(cont) {
    const [personas, secs] = await Promise.all([api("/api/personas"), api("/api/secciones")]);
    cont.innerHTML = `<div class="cabeza"><div><h1>Cuentas y permisos</h1>
      <p class="lede">Nadie se registra solo: cada cuenta se crea con un enlace de invitación. Los permisos se dan sección por sección.</p></div></div>
      <form class="caja acento" id="f-inv"><h2>Invitar a alguien</h2>
        ${rejillaPermisos(secs, {}, "ni")}
        <label class="chk"><input type="checkbox" id="ni-admin"> Dar también administración (secciones, cuentas, permisos y portada)</label>
        <div class="acciones"><button type="submit" class="btn">Crear enlace de invitación</button></div><div id="ni-enlace"></div></form>
      <div class="caja"><h2>Cuentas (${personas.length})</h2><div id="personas"></div></div>`;
    const fi = $("#f-inv");
    fi.onsubmit = (ev) => { ev.preventDefault(); enviar(fi, async () => {
      const r = await api("/api/invitaciones", { cuerpo: { tipo: "alta", admin: $("#ni-admin").checked, permisos: leerPermisos(fi, "ni", secs) } });
      mostrarEnlace($("#ni-enlace"), r.invitacion, "Enlace de invitación listo.");
    }); };
    $("#personas").innerHTML = personas.map((p) => `<div class="persona" data-id="${esc(p.id)}">
      <div class="cabeza" style="margin:0"><div><span class="n">${esc(p.alias)}</span> <span class="u">@${esc(p.usuario)}</span>
        ${p.admin ? ' <span class="et mag">administración</span>' : ""}${p.con_codigo ? ' <span class="et">con código</span>' : ""}${p.activa ? "" : ' <span class="et gris">desactivada</span>'}${p.id === yo.id ? ' <span class="et gris">tú</span>' : ""}</div>
        <div class="acciones" style="margin:0">${p.admin ? "" : '<button type="button" class="btn sec chico" data-acc="permisos">Permisos</button>'}
          ${p.id === yo.id ? "" : `<button type="button" class="btn fantasma chico" data-acc="admin">${p.admin ? "Quitar administración" : "Dar administración"}</button>
          <button type="button" class="btn fantasma chico" data-acc="restablecer">Enlace de contraseña</button>
          <button type="button" class="btn ${p.activa ? "peligro" : "sec"} chico" data-acc="activa">${p.activa ? "Desactivar" : "Reactivar"}</button>`}</div></div>
      ${p.admin ? "" : `<p class="ayuda">${resumenPermisos(p.permisos, secs)}</p>`}
      <div class="sub"></div></div>`).join("");
    $("#personas").onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const div = b.closest(".persona"); const p = personas.find((x) => x.id === div.dataset.id); const sub = $(".sub", div);
      try {
        if (b.dataset.acc === "permisos") {
          abrirDialogo(`<form id="f-perm">${cabDlg("Permisos de " + esc(p.alias))}${rejillaPermisos(secs, p.permisos, "pp")}
            <div class="pie-dlg"><button type="button" class="btn sec" data-cerrar>Cancelar</button><button type="submit" class="btn">Guardar permisos</button></div></form>`, (f) => {
            f.onsubmit = (e2) => { e2.preventDefault(); enviar(f, async () => { await api("/api/personas/editar", { cuerpo: { id: p.id, permisos: leerPermisos(f, "pp", secs) } }); aviso("Permisos guardados."); dlg.close(); ir(vista); }); };
          });
        } else if (b.dataset.acc === "admin") {
          if (!confirm(p.admin ? `¿Quitar la administración a ${p.alias}?` : `¿Dar administración a ${p.alias}? Podrá invitar, crear secciones, cambiar la portada y los permisos de todas las cuentas.`)) return;
          await api("/api/personas/editar", { cuerpo: { id: p.id, admin: !p.admin } }); aviso("Listo."); ir(vista);
        } else if (b.dataset.acc === "activa") {
          if (p.activa && !confirm(`¿Desactivar la cuenta de ${p.alias}? Se cierra su sesión y ya no podrá entrar. Lo que subió se queda.`)) return;
          await api("/api/personas/editar", { cuerpo: { id: p.id, activa: !p.activa } }); aviso(p.activa ? "Cuenta desactivada." : "Cuenta reactivada."); ir(vista);
        } else if (b.dataset.acc === "restablecer") {
          const r = await api("/api/invitaciones", { cuerpo: { tipo: "restablecer", persona: p.id } });
          mostrarEnlace(sub, r.invitacion, `Enlace para que ${esc(p.alias)} ponga una contraseña nueva.`);
        }
      } catch (e) { aviso(e.message, true); }
    };
  }
  function resumenPermisos(perms, secs) {
    const partes = secs.map((s) => { const p = perms[s.id]; if (!p) return null;
      const l = PERM.filter(([k]) => p[k]).map(([, t]) => t.toLowerCase()); return l.length ? `<b>${esc(s.nombre)}</b>: ${l.join(", ")}` : null; }).filter(Boolean);
    return partes.length ? partes.join(" · ") : "Sin permisos: solo ve las secciones públicas.";
  }

  async function vistaHistorial(cont) {
    const h = await api("/api/historial");
    cont.innerHTML = `<div class="cabeza"><div><h1>Historial</h1><p class="lede">Los últimos 300 cambios: quién hizo qué y cuándo. Solo lo ve la administración.</p></div></div>
      <div class="herr"><input type="search" id="hf" placeholder="Filtrar historial…" aria-label="Filtrar historial"></div>
      <div class="caja desplaza"><table class="tabla"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Detalle</th></tr></thead><tbody id="hb"></tbody></table></div>`;
    const pintar = (q) => { const w = norm(q).split(/\s+/).filter(Boolean);
      const l = h.filter((x) => { const t = norm([x.autor, x.accion, x.detalle].join(" ")); return w.every((p) => t.includes(p)); });
      $("#hb").innerHTML = l.map((x) => `<tr><td style="white-space:nowrap">${cuando(x.creado)}</td><td>${esc(x.autor || "—")}</td><td>${esc(x.accion)}</td><td>${esc(x.detalle)}</td></tr>`).join("") || '<tr><td colspan="4">Nada que mostrar.</td></tr>'; };
    pintar(""); $("#hf").oninput = (e) => pintar(e.target.value);
  }

  /* ---------- Mi cuenta ---------- */

  let qrListo = null;
  function cargarQR() {
    if (window.qrcode) return Promise.resolve();
    return qrListo || (qrListo = new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = "qrcode.js"; sc.onload = ok; sc.onerror = () => { qrListo = null; mal(new Error("No se pudo cargar el código QR.")); }; document.head.appendChild(sc); }));
  }

  async function vistaCuenta(cont) {
    cont.innerHTML = `<div class="cabeza"><div><h1>Mi cuenta</h1><p class="lede">${esc(yo.alias)} · usuario <b>${esc(yo.usuario)}</b>${yo.admin ? ' · <span class="et mag">administración</span>' : ""}</p></div></div>
      <div class="caja acento" id="c-cod"><h2>App de códigos</h2>
        ${yo.con_codigo ? `<p>Está <b>activada</b>: al entrar se pide tu contraseña y un código de 6 dígitos.</p>
          <form id="f-qcod"><label for="qc">Tu contraseña, para quitarla</label><input id="qc" type="password" autocomplete="current-password" required>
          <div class="acciones"><button type="submit" class="btn peligro">Quitar la app de códigos</button></div></form>`
        : `<p>Con la app activada, aunque alguien sepa tu contraseña no puede entrar sin tu teléfono. Sirve Aegis, 2FAS, Google o Microsoft Authenticator.</p>
          <div class="acciones"><button type="button" class="btn" id="b-acod">Activar</button></div><div id="acod"></div>`}</div>
      <form class="caja" id="f-clave"><h2>Cambiar contraseña</h2>
        <label for="ca">Contraseña actual</label><input id="ca" type="password" autocomplete="current-password" required>
        ${campoClaves()}
        ${yo.con_codigo ? '<label for="cc">Código de la app</label><input id="cc" type="text" inputmode="numeric" maxlength="6" required>' : ""}
        <div class="acciones"><button type="submit" class="btn">Cambiar contraseña</button></div></form>`;
    const fc = $("#f-clave");
    fc.onsubmit = (ev) => { ev.preventDefault(); enviar(fc, async () => {
      const nueva = leerClaves(fc);
      const s = await api("/api/sal", { cuerpo: { usuario: yo.usuario } });
      const sal = salNueva();
      await api("/api/clave", { cuerpo: { derivada_actual: await derivar($("#ca", fc).value, s.sal, s.vueltas), sal, derivada: await derivar(nueva, sal), codigo: yo.con_codigo ? $("#cc", fc).value.trim() : "" } });
      fc.reset(); aviso("Contraseña cambiada. Se cerraron tus otras sesiones.");
    }); };
    if (yo.con_codigo) {
      const fq = $("#f-qcod");
      fq.onsubmit = (ev) => { ev.preventDefault(); enviar(fq, async () => {
        const s = await api("/api/sal", { cuerpo: { usuario: yo.usuario } });
        await api("/api/codigo/quitar", { cuerpo: { derivada_actual: await derivar($("#qc", fq).value, s.sal, s.vueltas) } });
        aviso("App de códigos quitada."); await cargar({ tipo: "cuenta" });
      }); };
    } else {
      $("#b-acod").onclick = async () => {
        try {
          const r = await api("/api/codigo/activar", { cuerpo: {} });
          let qr = "";
          try { await cargarQR(); const q = window.qrcode(0, "M"); q.addData(r.uri); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { /* sin QR: queda la clave */ }
          $("#acod").innerHTML = `<form id="f-acod" style="margin-top:14px">
            <p>1. En tu app, agrega una cuenta escaneando este código${qr ? "" : " (no se pudo dibujar: usa la clave)"}:</p>
            ${qr ? `<div class="qr">${qr}</div>` : ""}
            <p class="ayuda">O escribe esta clave a mano: <span class="secreto">${esc(r.secreto.replace(/(.{4})/g, "$1 ").trim())}</span></p>
            <label for="ac">2. Escribe el código de 6 dígitos que muestra la app</label><input id="ac" type="text" inputmode="numeric" maxlength="6" required autocomplete="one-time-code" style="max-width:200px">
            <div class="acciones"><button type="submit" class="btn">Confirmar y activar</button></div></form>`;
          $("#b-acod").hidden = true;
          const fa = $("#f-acod"); $("#ac", fa).focus();
          fa.onsubmit = (ev) => { ev.preventDefault(); enviar(fa, async () => {
            await api("/api/codigo/activar", { cuerpo: { secreto: r.secreto, codigo: $("#ac", fa).value.trim() } });
            aviso("App de códigos activada."); await cargar({ tipo: "cuenta" });
          }); };
        } catch (e) { aviso(e.message, true); }
      };
    }
  }

  /* ---------- Arranque ---------- */

  function arrancar() {
    if (!BASE) return sinServidor();
    const h = location.hash;
    const m = h.match(/^#invitacion=([0-9a-f]{48})$/);
    if (m) return pantallaInvitacion(m[1]);
    if (h === "#instalar") return pantallaInstalar();
    if (ficha) return cargar();
    pantallaIngreso();
  }
  window.addEventListener("hashchange", () => { if (/^#(invitacion=|instalar$)/.test(location.hash)) arrancar(); });
  arrancar();
})();

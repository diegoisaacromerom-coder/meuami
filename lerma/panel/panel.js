// Panel de Lerma: cuentas, secciones, permisos por sección y archivos.
// Todas las reglas las aplica el servidor; esta página solo muestra lo que él permite.
(function () {
  "use strict";
  const C = window.LERMA_CONFIG || {};
  const BASE = String(C.SERVIDOR || "").replace(/\/+$/, "");
  const CLAVE_FICHA = "lerma_ficha";
  const VUELTAS = 310000;
  const MIN_CLAVE = 12;
  const PERM = [["ver", "Ver"], ["subir", "Subir y publicar"], ["editar", "Editar ajenas"], ["borrar", "Borrar ajenas"]];

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const app = $("#app");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const fechaBonita = (iso) => { const p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? `${+p[2]} ${MES[+p[1] - 1]} ${p[0]}` : esc(iso); };
  const cuando = (iso) => { try { return new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return iso; } };
  const peso = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  const hoy = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const salNueva = () => hex(crypto.getRandomValues(new Uint8Array(16)));

  async function derivar(clave, sal, vueltas) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
    const s = Uint8Array.from(sal.match(/../g).map((h) => parseInt(h, 16)));
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: s, iterations: vueltas || VUELTAS, hash: "SHA-256" }, base, 256));
  }

  /* ---------- Sesión (solo en esta pestaña: se borra al cerrar el navegador) ---------- */
  let ficha = null;
  try { const g = JSON.parse(sessionStorage.getItem(CLAVE_FICHA) || "null"); if (g && new Date(g.expira) > new Date()) ficha = g.ficha; } catch (e) { /* sin almacenamiento */ }
  function fijarFicha(f, expira) {
    ficha = f;
    try { f ? sessionStorage.setItem(CLAVE_FICHA, JSON.stringify({ ficha: f, expira })) : sessionStorage.removeItem(CLAVE_FICHA); } catch (e) { /* sin almacenamiento */ }
  }

  async function api(ruta, op) {
    op = op || {};
    const h = {};
    if (ficha) h["X-Sesion"] = ficha;
    let body;
    if (op.archivo) { body = op.archivo; h["Content-Type"] = op.archivo.type || "application/octet-stream"; }
    else if (op.cuerpo !== undefined) { body = JSON.stringify(op.cuerpo); h["Content-Type"] = "application/json"; }
    let r;
    try { r = await fetch(BASE + ruta, { method: body !== undefined ? "POST" : "GET", headers: h, body }); }
    catch (e) { throw new Error("No hay conexión con el servidor. Revisa tu internet e intenta de nuevo."); }
    let j = null; try { j = await r.json(); } catch (e) { /* vacío */ }
    if (r.status === 401 && ficha && !/ingreso|clave|codigo/.test(ruta)) { fijarFicha(null); setTimeout(pantallaIngreso, 0); }
    if (!r.ok) { const e = new Error((j && j.error) || "El servidor respondió con un error (" + r.status + ")."); e.status = r.status; throw e; }
    return j;
  }

  function aviso(msg, mal) {
    const d = document.createElement("div");
    d.className = "aviso" + (mal ? " mal" : "");
    d.textContent = msg;
    $("#avisos").appendChild(d);
    setTimeout(() => d.remove(), mal ? 7000 : 3500);
  }

  // Corre una acción de formulario: desactiva el botón y muestra el error dentro del formulario.
  async function enviar(form, fn) {
    const b = $("button[type=submit]", form) || $("button", form);
    const caja = $(".error", form); if (caja) caja.remove();
    if (b) b.disabled = true;
    try { await fn(); }
    catch (e) {
      const d = document.createElement("div"); d.className = "error"; d.setAttribute("role", "alert"); d.textContent = e.message;
      form.appendChild(d);
    } finally { if (b && b.isConnected) b.disabled = false; }
  }

  const campoClaves = (ayuda) => `
    <label for="c1">Contraseña</label><input id="c1" type="password" autocomplete="new-password" required minlength="${MIN_CLAVE}">
    <p class="ayuda">${ayuda || `Al menos ${MIN_CLAVE} caracteres. Una frase de varias palabras es más segura y fácil de recordar.`}</p>
    <label for="c2">Repite la contraseña</label><input id="c2" type="password" autocomplete="new-password" required minlength="${MIN_CLAVE}">`;
  function leerClaves(form) {
    const a = $("#c1", form).value, b = $("#c2", form).value;
    if (a.length < MIN_CLAVE) throw new Error(`La contraseña debe tener al menos ${MIN_CLAVE} caracteres.`);
    if (a !== b) throw new Error("Las dos contraseñas no coinciden.");
    return a;
  }

  function barraSesion() {
    const s = $("#sesion");
    if (!yo) { s.innerHTML = ""; return; }
    s.innerHTML = `<span class="alias">${esc(yo.alias)}${yo.admin ? ' · <span class="et mor">administración</span>' : ""}</span><button class="sec chico" type="button" id="b-salir">Salir</button>`;
    $("#b-salir").onclick = async () => { try { await api("/api/salir", { cuerpo: {} }); } catch (e) { /* igual se sale */ } fijarFicha(null); yo = null; barraSesion(); pantallaIngreso(); };
  }

  /* ---------- Sin servidor, ingreso, instalación e invitaciones ---------- */

  function sinServidor() {
    app.innerHTML = `<div class="caja angosta"><h1>Panel en configuración</h1>
      <p>Todavía no está conectado el servidor del micrositio. Cuando esté desplegado, pon su dirección en <code>lerma/config.js</code> (campo <code>SERVIDOR</code>).</p>
      <p class="ayuda">Los pasos están en <code>servidor-lerma/GUIA.md</code> del repositorio.</p></div>`;
  }

  function pantallaIngreso() {
    yo = null; barraSesion();
    app.innerHTML = `<form class="caja angosta" id="f-ing" autocomplete="on">
      <h1>Entrar</h1>
      <p class="lede">Solo para quienes tienen cuenta. Las cuentas se crean con un enlace de invitación de la administración.</p>
      <label for="u">Usuario</label><input id="u" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="p">Contraseña</label><input id="p" type="password" autocomplete="current-password" required>
      <div id="cod" hidden><label for="k">Código de la app de autenticación</label><input id="k" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></div>
      <div class="acciones"><button type="submit">Entrar</button></div>
      <p class="ayuda">¿Olvidaste tu contraseña? Pide a la administración un enlace para poner una nueva.</p>
    </form>`;
    const f = $("#f-ing");
    $("#u", f).focus();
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
    app.innerHTML = `<form class="caja angosta" id="f-ins">
      <h1>Instalar el panel</h1>
      <p class="lede">Solo se hace una vez: crea la primera cuenta de administración. Usa la clave de instalación que pusiste al desplegar el servidor.</p>
      <label for="ci">Clave de instalación</label><input id="ci" type="password" autocomplete="off" required>
      <div class="acciones"><button type="submit">Continuar</button></div></form>`;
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
    catch (e) { app.innerHTML = `<div class="caja angosta"><h1>Enlace no válido</h1><p>${esc(e.message)}</p><div class="acciones"><button type="button" id="b-ir">Ir a entrar</button></div></div>`; $("#b-ir").onclick = () => { history.replaceState(null, "", location.pathname); pantallaIngreso(); }; return; }
    const alta = inv.tipo === "alta";
    app.innerHTML = `<form class="caja angosta" id="f-inv">
      <h1>${alta ? "Crear tu cuenta" : "Poner una contraseña nueva"}</h1>
      ${alta ? `<p class="lede">${inv.admin ? "Esta cuenta tendrá <b>administración</b>: podrá crear secciones, invitar y dar permisos." : "La administración ya te dio permisos en algunas secciones."} El enlace solo sirve una vez.</p>
        <label for="iu">Usuario</label><input id="iu" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required pattern="[a-z0-9._\\-]{3,40}">
        <p class="ayuda">De 3 a 40 minúsculas, números, punto o guion. No uses tu nombre ni tu matrícula: por ejemplo <i>prensa.lerma</i>.</p>
        <label for="ia">Alias</label><input id="ia" type="text" maxlength="40" required>
        <p class="ayuda">Cómo te verá el resto de las cuentas en el panel (por ejemplo, la comisión). No se muestra en la página pública.</p>`
      : `<p class="lede">Cuenta <b>${esc(inv.usuario)}</b>. Al guardar se cierran sus otras sesiones y se quita la app de códigos, si la tenía.</p>`}
      ${campoClaves()}
      <div class="acciones"><button type="submit">${alta ? "Crear cuenta" : "Guardar contraseña"}</button></div></form>`;
    const f = $("#f-inv");
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const clave = leerClaves(f);
      const sal = salNueva();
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

  let yo = null, secciones = [], vista = null;

  async function cargar(destino) {
    app.innerHTML = '<p class="cargando">Cargando…</p>';
    try {
      [yo, secciones] = await Promise.all([api("/api/yo"), api("/api/secciones")]);
    } catch (e) { if (e.status !== 401) app.innerHTML = `<div class="error">${esc(e.message)}</div>`; return; }
    barraSesion();
    const v = destino || vista;
    if (v && (v.tipo !== "seccion" || secciones.some((s) => s.id === v.id))) return ir(v);
    ir(secciones.length ? { tipo: "seccion", id: secciones[0].id } : { tipo: "cuenta" });
  }

  function ir(v) {
    vista = v;
    app.innerHTML = `<div class="rejilla"><nav class="lateral" aria-label="Panel" id="lateral"></nav><div id="vista"></div></div>`;
    const lat = $("#lateral");
    const boton = (txt, v2, et) => `<button type="button" data-v='${esc(JSON.stringify(v2))}' aria-current="${JSON.stringify(v2) === JSON.stringify(vista)}"><span>${esc(txt)}</span>${et || ""}</button>`;
    let h = '<div class="t">Secciones</div>';
    h += secciones.length ? secciones.map((s) => boton(s.nombre, { tipo: "seccion", id: s.id }, s.visibilidad === "publica" ? '<span class="et">pública</span>' : '<span class="et int">interna</span>')).join("") : '<p class="ayuda" style="margin:4px 10px">Aún no tienes acceso a ninguna sección.</p>';
    if (yo.admin) h += '<div class="t">Administración</div>' + boton("Secciones", { tipo: "secciones" }) + boton("Cuentas y permisos", { tipo: "cuentas" }) + boton("Historial", { tipo: "historial" });
    h += '<div class="t">Tú</div>' + boton("Mi cuenta", { tipo: "cuenta" });
    lat.innerHTML = h;
    lat.onclick = (e) => { const b = e.target.closest("button[data-v]"); if (b) ir(JSON.parse(b.dataset.v)); };
    const cont = $("#vista");
    const f = { seccion: vistaSeccion, secciones: vistaSecciones, cuentas: vistaCuentas, historial: vistaHistorial, cuenta: vistaCuenta }[v.tipo];
    (f || vistaCuenta)(cont, v).catch((e) => { cont.innerHTML = `<div class="error">${esc(e.message)}</div>`; });
  }

  /* ---------- Secciones y entradas ---------- */

  const puedeEditar = (e, p) => p.editar || (p.subir && e.autor === yo.id);
  const puedeBorrar = (e, p) => p.borrar || (p.subir && e.autor === yo.id);

  async function vistaSeccion(cont, v) {
    const s = secciones.find((x) => x.id === v.id);
    const p = s.mis_permisos;
    cont.innerHTML = '<p class="cargando">Cargando entradas…</p>';
    const ents = await api("/api/entradas?seccion=" + encodeURIComponent(s.id));
    const pub = s.visibilidad === "publica";
    cont.innerHTML = `<div class="cabeza"><div><h1>${esc(s.nombre)} <span class="et ${pub ? "" : "int"}">${pub ? "pública" : "interna"}</span></h1>
      ${s.descripcion ? `<p class="lede">${esc(s.descripcion)}</p>` : ""}</div>
      ${p.subir ? '<button type="button" id="b-nueva">+ Nueva entrada</button>' : ""}</div>
      ${pub ? (p.subir ? '<p class="nota">Lo que subas aquí <b>se publica de inmediato</b> en meuami.org/lerma. Revisa que no lleve datos personales (nombres, matrículas, teléfonos, firmas) antes de subirlo.</p>' : "")
        : '<p class="nota int">Sección interna: nada de lo que hay aquí sale en la página pública. Solo la ven las cuentas con permiso.</p>'}
      <div id="form-entrada"></div>
      <div class="entradas" id="lista"></div>`;
    if (p.subir) $("#b-nueva").onclick = () => formEntrada(s, null);
    const lista = $("#lista");
    if (!ents.length) { lista.innerHTML = `<div class="vacio">Todavía no hay entradas en esta sección.${p.subir ? " Usa «Nueva entrada» para subir la primera." : ""}</div>`; return; }
    lista.innerHTML = ents.map((e) => `<article class="entrada${e.visible ? "" : " oculta"}" data-id="${esc(e.id)}">
      <div class="meta"><span>${fechaBonita(e.fecha)}</span>${e.tipo ? `<span>· ${esc(e.tipo)}</span>` : ""}${e.visible ? "" : '<span class="et gris">oculta</span>'}</div>
      <h3>${esc(e.titulo)}</h3>${e.de ? `<div class="de">${esc(e.de)}</div>` : ""}
      ${e.texto ? `<details><summary>Ver texto</summary><p class="txt">${esc(e.texto)}</p></details>` : ""}
      ${e.archivos.length ? `<ul class="archivos">${e.archivos.map((a) => `<li data-a="${esc(a.id)}"><span class="n">${esc(a.nombre)} <small>${peso(a.tamano)}</small></span>
        <button type="button" class="sec chico" data-acc="abrir">Abrir</button>${puedeBorrar(e, p) ? '<button type="button" class="peligro chico" data-acc="quitar">Quitar</button>' : ""}</li>`).join("")}</ul>` : ""}
      <div class="pie"><span>Subida por ${esc(e.autor_alias || "una cuenta ya borrada")} · ${cuando(e.creada)}</span>
        <span>${puedeEditar(e, p) ? '<button type="button" class="sec chico" data-acc="editar">Editar</button> <button type="button" class="sec chico" data-acc="adjuntar">Adjuntar archivos</button>' : ""}
        ${puedeBorrar(e, p) ? ' <button type="button" class="peligro chico" data-acc="borrar">Borrar</button>' : ""}</span></div>
      <div class="sub"></div></article>`).join("");
    lista.onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const art = b.closest(".entrada"); const e = ents.find((x) => x.id === art.dataset.id);
      const acc = b.dataset.acc;
      try {
        if (acc === "abrir") await abrirArchivo(s, e, b.closest("li").dataset.a);
        else if (acc === "quitar") {
          const a = e.archivos.find((x) => x.id === b.closest("li").dataset.a);
          if (!confirm(`¿Quitar el archivo «${a.nombre}»? No se puede deshacer.`)) return;
          await api("/api/archivos/borrar", { cuerpo: { id: a.id } }); aviso("Archivo quitado."); ir(vista);
        } else if (acc === "editar") formEntrada(s, e);
        else if (acc === "adjuntar") formAdjuntar(s, e, $(".sub", art));
        else if (acc === "borrar") {
          if (!confirm(`¿Borrar «${e.titulo}» y sus ${e.archivos.length} archivos? No se puede deshacer.`)) return;
          await api("/api/entradas/borrar", { cuerpo: { id: e.id } }); aviso("Entrada borrada."); ir(vista);
        }
      } catch (err) { aviso(err.message, true); }
    };
  }

  async function abrirArchivo(s, e, id) {
    if (s.visibilidad === "publica" && e.visible) { window.open(BASE + "/archivo/" + id, "_blank", "noopener"); return; }
    const r = await api("/api/archivos/enlace?id=" + encodeURIComponent(id));
    location.href = BASE + r.url; // se descarga; el enlace caduca en 5 minutos
  }

  function selectorArchivos(id) {
    return `<label for="${id}">Archivos</label><input id="${id}" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.docx,.xlsx,.pptx,.doc,.xls,.odt,.txt,.csv,.zip,.mp3,.m4a,.mp4">
      <p class="ayuda">PDF, imágenes, Office, texto, audio, video o ZIP. Las fotos se limpian aquí, en tu navegador, antes de subirse: se les quitan la ubicación, la fecha y los datos de la cámara. Los PDF y documentos de Office se suben tal cual: revisa que sus propiedades no lleven tu nombre.</p>
      <div class="progreso" aria-live="polite"></div>`;
  }

  // Vuelve a dibujar las fotos en un lienzo: el archivo nuevo ya no trae EXIF (GPS, cámara, fecha).
  async function limpiarImagen(f) {
    const tipo = { "image/jpeg": "image/jpeg", "image/png": "image/png", "image/webp": "image/webp" }[f.type];
    if (!tipo || typeof createImageBitmap !== "function") return f;
    const bm = await createImageBitmap(f, { imageOrientation: "from-image" });
    const cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height;
    cv.getContext("2d").drawImage(bm, 0, 0); if (bm.close) bm.close();
    const blob = await new Promise((ok) => cv.toBlob(ok, tipo, 0.92));
    if (!blob) throw new Error("No se pudo preparar la imagen " + f.name + ".");
    return new File([blob], f.name, { type: tipo });
  }

  async function subirArchivos(entradaId, input) {
    const files = [...input.files];
    const prog = input.parentElement.querySelector(".progreso") || input.nextElementSibling;
    let hechos = 0;
    for (const f0 of files) {
      if (prog) prog.textContent = `Subiendo ${hechos + 1} de ${files.length}: ${f0.name}…`;
      const f = await limpiarImagen(f0);
      await api(`/api/archivos?entrada=${encodeURIComponent(entradaId)}&nombre=${encodeURIComponent(f0.name)}`, { archivo: f });
      hechos++;
    }
    if (prog) prog.textContent = "";
    return hechos;
  }

  function formEntrada(s, e) {
    const caja = $("#form-entrada");
    const tipos = s.tipos || [];
    const nuevo = !e; e = e || { titulo: "", fecha: hoy(), tipo: tipos[0] || "", de: "", texto: "", visible: 1 };
    caja.innerHTML = `<form class="caja" id="f-ent">
      <h2>${nuevo ? "Nueva entrada en " + esc(s.nombre) : "Editar entrada"}</h2>
      <label for="et">Título</label><input id="et" type="text" maxlength="200" required value="${esc(e.titulo)}">
      <div class="fila"><div><label for="ef">Fecha del documento</label><input id="ef" type="date" required value="${esc(e.fecha)}"></div>
      <div><label for="ety">Tipo</label>${tipos.length ? `<select id="ety">${tipos.map((t) => `<option${t === e.tipo ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>` : `<input id="ety" type="text" maxlength="40" value="${esc(e.tipo)}">`}</div></div>
      <label for="ed">Quién lo emite <span class="ayuda">(opcional)</span></label><input id="ed" type="text" maxlength="120" value="${esc(e.de)}" placeholder="Por ejemplo: Asamblea de Lerma, Rectoría de Unidad">
      <p class="ayuda">Identifica instancias por su cargo o nombre colectivo, no a personas.</p>
      <label for="ex">Texto <span class="ayuda">(opcional)</span></label><textarea id="ex" maxlength="30000">${esc(e.texto)}</textarea>
      ${nuevo ? selectorArchivos("ea") : ""}
      <label class="chk"><input id="ev" type="checkbox"${e.visible ? " checked" : ""}> ${s.visibilidad === "publica" ? "Visible en la página pública" : "Visible para las cuentas con permiso"}</label>
      <div class="acciones"><button type="submit">${nuevo ? (s.visibilidad === "publica" ? "Publicar" : "Guardar") : "Guardar cambios"}</button><button type="button" class="sec" id="b-canc">Cancelar</button></div></form>`;
    const f = $("#f-ent");
    caja.scrollIntoView({ behavior: "smooth", block: "start" });
    $("#et", f).focus();
    $("#b-canc").onclick = () => { caja.innerHTML = ""; };
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const c = { titulo: $("#et", f).value.trim(), fecha: $("#ef", f).value, tipo: $("#ety", f).value.trim(), de: $("#ed", f).value.trim(), texto: $("#ex", f).value, visible: $("#ev", f).checked };
      if (nuevo) {
        const r = await api("/api/entradas", { cuerpo: { seccion: s.id, ...c } });
        let n = 0;
        try { n = await subirArchivos(r.id, $("#ea", f)); }
        catch (err) { aviso("La entrada se guardó, pero un archivo no se subió: " + err.message, true); ir(vista); return; }
        aviso(s.visibilidad === "publica" ? `Publicado${n ? ` con ${n} archivo${n > 1 ? "s" : ""}` : ""}.` : "Guardado.");
      } else {
        await api("/api/entradas/editar", { cuerpo: { id: e.id, ...c } });
        aviso("Cambios guardados.");
      }
      ir(vista);
    }); };
  }

  function formAdjuntar(s, e, caja) {
    caja.innerHTML = `<form class="caja" style="margin:12px 0 0;box-shadow:none;background:var(--paper)">${selectorArchivos("aa-" + e.id)}
      <div class="acciones"><button type="submit">Subir</button><button type="button" class="sec" data-c>Cancelar</button></div></form>`;
    const f = $("form", caja);
    $("[data-c]", f).onclick = () => { caja.innerHTML = ""; };
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const inp = $("input[type=file]", f);
      if (!inp.files.length) throw new Error("Elige al menos un archivo.");
      const n = await subirArchivos(e.id, inp);
      aviso(`${n} archivo${n > 1 ? "s" : ""} subido${n > 1 ? "s" : ""}.`); ir(vista);
    }); };
  }

  /* ---------- Administración: secciones ---------- */

  async function vistaSecciones(cont) {
    const secs = await api("/api/secciones");
    cont.innerHTML = `<h1>Secciones</h1>
      <p class="lede">Las <b>públicas</b> salen en meuami.org/lerma en el orden que les pongas. Las <b>internas</b> nunca salen: solo las ven las cuentas a las que les des permiso.</p>
      <div class="caja"><table class="tabla"><thead><tr><th>Orden</th><th>Sección</th><th>Visibilidad</th><th class="c">Entradas</th><th></th></tr></thead><tbody>
      ${secs.map((s) => `<tr data-id="${esc(s.id)}"><td>${s.orden}</td><td><b>${esc(s.nombre)}</b><br><small class="ayuda">${esc((s.tipos || []).join(" · ") || "sin tipos")}</small></td>
        <td><span class="et ${s.visibilidad === "publica" ? "" : "int"}">${s.visibilidad === "publica" ? "pública" : "interna"}</span></td><td class="c">${s.n}</td>
        <td style="text-align:right;white-space:nowrap"><button type="button" class="sec chico" data-acc="editar">Editar</button> <button type="button" class="peligro chico" data-acc="borrar">Borrar</button></td></tr>`).join("")}
      </tbody></table></div>
      <div id="f-sec-caja"></div>
      <div class="acciones"><button type="button" id="b-nsec">+ Nueva sección</button></div>`;
    $("#b-nsec").onclick = () => formSeccion(null);
    $("tbody", cont).onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const s = secs.find((x) => x.id === b.closest("tr").dataset.id);
      if (b.dataset.acc === "editar") return formSeccion(s);
      if (s.n > 0) return aviso(`«${s.nombre}» tiene ${s.n} entradas. Bórralas antes de borrar la sección.`, true);
      if (!confirm(`¿Borrar la sección «${s.nombre}»?`)) return;
      try { await api("/api/secciones/borrar", { cuerpo: { id: s.id } }); aviso("Sección borrada."); cargar(); } catch (e) { aviso(e.message, true); }
    };
  }

  function formSeccion(s) {
    const caja = $("#f-sec-caja");
    const nueva = !s; s = s || { nombre: "", descripcion: "", visibilidad: "interna", tipos: [], orden: "" };
    caja.innerHTML = `<form class="caja" id="f-sec"><h2>${nueva ? "Nueva sección" : "Editar «" + esc(s.nombre) + "»"}</h2>
      <label for="sn">Nombre</label><input id="sn" type="text" maxlength="80" required value="${esc(s.nombre)}">
      <label for="sd">Descripción <span class="ayuda">(se muestra debajo del título)</span></label><textarea id="sd" maxlength="600" style="min-height:70px">${esc(s.descripcion)}</textarea>
      <label>Visibilidad</label>
      <label class="chk"><input type="radio" name="sv" value="publica"${s.visibilidad === "publica" ? " checked" : ""}> Pública: sale en meuami.org/lerma</label>
      <label class="chk"><input type="radio" name="sv" value="interna"${s.visibilidad === "interna" ? " checked" : ""}> Interna: solo cuentas con permiso</label>
      <div class="fila"><div><label for="st">Tipos de entrada</label><input id="st" type="text" value="${esc((s.tipos || []).join(", "))}" placeholder="Minuta, Oficio, Acuerdo">
      <p class="ayuda">Separados por comas. Sirven de filtro en la página pública. Vacío = tipo libre.</p></div>
      <div><label for="so">Orden</label><input id="so" type="number" min="0" max="999" value="${esc(s.orden)}"></div></div>
      <div class="acciones"><button type="submit">${nueva ? "Crear sección" : "Guardar"}</button><button type="button" class="sec" id="b-sc">Cancelar</button></div></form>`;
    const f = $("#f-sec"); $("#sn", f).focus();
    $("#b-sc").onclick = () => { caja.innerHTML = ""; };
    f.onsubmit = (ev) => { ev.preventDefault(); enviar(f, async () => {
      const vis = $("input[name=sv]:checked", f).value;
      if (!nueva && s.visibilidad === "interna" && vis === "publica" && !confirm(`Todo lo que hay en «${s.nombre}» (${s.n} entradas) pasará a verse en la página pública. ¿Seguir?`)) return;
      const c = { nombre: $("#sn", f).value.trim(), descripcion: $("#sd", f).value.trim(), visibilidad: vis, tipos: $("#st", f).value };
      if ($("#so", f).value !== "") c.orden = $("#so", f).value;
      if (nueva) await api("/api/secciones", { cuerpo: c }); else await api("/api/secciones/editar", { cuerpo: { id: s.id, ...c } });
      aviso(nueva ? "Sección creada. Ahora da permisos en «Cuentas y permisos»." : "Sección guardada.");
      await cargar({ tipo: "secciones" });
    }); };
  }

  /* ---------- Administración: cuentas y permisos ---------- */

  function rejillaPermisos(secs, actuales, nombre) {
    return `<div class="desplaza"><table class="tabla"><thead><tr><th>Sección</th>${PERM.map(([, t]) => `<th class="c">${t}</th>`).join("")}</tr></thead><tbody>
      ${secs.map((s) => { const p = actuales[s.id] || {}; const pub = s.visibilidad === "publica";
        return `<tr><td>${esc(s.nombre)} <span class="et ${pub ? "" : "int"}">${pub ? "pública" : "interna"}</span></td>${PERM.map(([k, t]) =>
          k === "ver" && pub ? '<td class="c"><span class="ayuda">todos</span></td>'
          : `<td class="c"><input type="checkbox" name="${nombre}" data-s="${esc(s.id)}" data-k="${k}" aria-label="${esc(t + " en " + s.nombre)}"${p[k] ? " checked" : ""}></td>`).join("")}</tr>`; }).join("")}
      </tbody></table></div>
      <p class="ayuda"><b>Subir y publicar</b>: crear entradas y adjuntar archivos; también editar y borrar las propias. En secciones públicas lo subido se publica de inmediato. <b>Editar ajenas</b> y <b>Borrar ajenas</b>: sobre lo que subieron otras cuentas. Quien puede subir, editar o borrar, también puede ver.</p>`;
  }
  function leerPermisos(raiz, nombre, secs) {
    const out = {};
    for (const s of secs) out[s.id] = { ver: 0, subir: 0, editar: 0, borrar: 0 };
    $$(`input[name="${nombre}"]`, raiz).forEach((i) => { out[i.dataset.s][i.dataset.k] = i.checked ? 1 : 0; });
    return out;
  }
  const enlaceInvitacion = (t) => location.origin + location.pathname + "#invitacion=" + t;
  function mostrarEnlace(caja, t, texto) {
    caja.innerHTML = `<div class="nota"><b>${texto}</b> Sirve una sola vez y caduca en 72 horas. Mándalo por un canal privado a la persona, no en un grupo.
      <div class="enlace"><input type="text" readonly value="${esc(enlaceInvitacion(t))}" aria-label="Enlace"><button type="button" class="chico">Copiar</button></div></div>`;
    const inp = $("input", caja); inp.select();
    $("button", caja).onclick = async () => { try { await navigator.clipboard.writeText(inp.value); aviso("Enlace copiado."); } catch (e) { inp.select(); document.execCommand("copy"); aviso("Enlace copiado."); } };
  }

  async function vistaCuentas(cont) {
    const [personas, secs] = await Promise.all([api("/api/personas"), api("/api/secciones")]);
    cont.innerHTML = `<h1>Cuentas y permisos</h1>
      <p class="lede">Nadie se registra solo: cada cuenta se crea con un enlace de invitación. Los permisos se dan sección por sección.</p>
      <form class="caja" id="f-inv"><h2>Invitar a alguien</h2>
        ${rejillaPermisos(secs, {}, "ni")}
        <label class="chk"><input type="checkbox" id="ni-admin"> Dar también administración (podrá crear secciones, invitar y cambiar permisos)</label>
        <div class="acciones"><button type="submit">Crear enlace de invitación</button></div><div id="ni-enlace"></div></form>
      <div class="caja"><h2>Cuentas (${personas.length})</h2><div id="personas"></div></div>`;
    const fi = $("#f-inv");
    fi.onsubmit = (ev) => { ev.preventDefault(); enviar(fi, async () => {
      const r = await api("/api/invitaciones", { cuerpo: { tipo: "alta", admin: $("#ni-admin").checked, permisos: leerPermisos(fi, "ni", secs) } });
      mostrarEnlace($("#ni-enlace"), r.invitacion, "Enlace de invitación listo.");
    }); };
    $("#personas").innerHTML = personas.map((p) => `<div class="persona" data-id="${esc(p.id)}">
      <div class="cabeza"><div><span class="n">${esc(p.alias)}</span> <span class="u">@${esc(p.usuario)}</span>
        ${p.admin ? ' <span class="et mor">administración</span>' : ""}${p.con_codigo ? ' <span class="et">con código</span>' : ""}${p.activa ? "" : ' <span class="et gris">desactivada</span>'}${p.id === yo.id ? ' <span class="et gris">tú</span>' : ""}</div>
        <div class="acciones" style="margin:0">${p.admin ? "" : '<button type="button" class="sec chico" data-acc="permisos">Permisos</button>'}
          ${p.id === yo.id ? "" : `<button type="button" class="sec chico" data-acc="admin">${p.admin ? "Quitar administración" : "Dar administración"}</button>
          <button type="button" class="sec chico" data-acc="restablecer">Enlace de contraseña</button>
          <button type="button" class="${p.activa ? "peligro" : "sec"} chico" data-acc="activa">${p.activa ? "Desactivar" : "Reactivar"}</button>`}</div></div>
      ${p.admin ? "" : `<p class="ayuda">${resumenPermisos(p.permisos, secs)}</p>`}
      <div class="sub"></div></div>`).join("");
    $("#personas").onclick = async (ev) => {
      const b = ev.target.closest("button[data-acc]"); if (!b) return;
      const div = b.closest(".persona"); const p = personas.find((x) => x.id === div.dataset.id); const sub = $(".sub", div);
      try {
        if (b.dataset.acc === "permisos") {
          sub.innerHTML = `<form class="caja" style="box-shadow:none;background:var(--paper);margin:10px 0 0">${rejillaPermisos(secs, p.permisos, "pp-" + p.id)}
            <div class="acciones"><button type="submit">Guardar permisos</button><button type="button" class="sec" data-c>Cancelar</button></div></form>`;
          const f = $("form", sub); $("[data-c]", f).onclick = () => { sub.innerHTML = ""; };
          f.onsubmit = (e2) => { e2.preventDefault(); enviar(f, async () => { await api("/api/personas/editar", { cuerpo: { id: p.id, permisos: leerPermisos(f, "pp-" + p.id, secs) } }); aviso("Permisos guardados."); ir(vista); }); };
        } else if (b.dataset.acc === "admin") {
          if (!confirm(p.admin ? `¿Quitar la administración a ${p.alias}?` : `¿Dar administración a ${p.alias}? Podrá invitar, crear secciones y cambiar permisos de todas las cuentas.`)) return;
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
    cont.innerHTML = `<h1>Historial</h1><p class="lede">Los últimos 300 cambios: quién hizo qué y cuándo. Solo lo ve la administración.</p>
      <div class="caja desplaza"><table class="tabla"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Detalle</th></tr></thead><tbody>
      ${h.map((x) => `<tr><td style="white-space:nowrap">${cuando(x.creado)}</td><td>${esc(x.autor || "—")}</td><td>${esc(x.accion)}</td><td>${esc(x.detalle)}</td></tr>`).join("") || '<tr><td colspan="4">Sin cambios todavía.</td></tr>'}
      </tbody></table></div>`;
  }

  /* ---------- Mi cuenta ---------- */

  let qrListo = null;
  function cargarQR() {
    if (window.qrcode) return Promise.resolve();
    return qrListo || (qrListo = new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = "qrcode.js"; sc.onload = ok; sc.onerror = () => { qrListo = null; mal(new Error("No se pudo cargar el código QR.")); }; document.head.appendChild(sc); }));
  }

  async function vistaCuenta(cont) {
    cont.innerHTML = `<h1>Mi cuenta</h1><p class="lede">${esc(yo.alias)} · usuario <b>${esc(yo.usuario)}</b></p>
      <form class="caja" id="f-clave"><h2>Cambiar contraseña</h2>
        <label for="ca">Contraseña actual</label><input id="ca" type="password" autocomplete="current-password" required>
        ${campoClaves()}
        ${yo.con_codigo ? '<label for="cc">Código de la app</label><input id="cc" type="text" inputmode="numeric" maxlength="6" required>' : ""}
        <div class="acciones"><button type="submit">Cambiar contraseña</button></div></form>
      <div class="caja" id="c-cod"><h2>App de códigos (segundo paso)</h2>
        ${yo.con_codigo ? `<p>Está <b>activada</b>: al entrar se pide tu contraseña y un código de 6 dígitos.</p>
          <form id="f-qcod"><label for="qc">Tu contraseña, para quitarla</label><input id="qc" type="password" autocomplete="current-password" required>
          <div class="acciones"><button type="submit" class="peligro">Quitar la app de códigos</button></div></form>`
        : `<p>Con la app activada, aunque alguien sepa tu contraseña no puede entrar sin tu teléfono. Sirve cualquier app de autenticación (Google Authenticator, Microsoft Authenticator, Aegis, 2FAS…).</p>
          <div class="acciones"><button type="button" id="b-acod">Activar</button></div><div id="acod"></div>`}</div>`;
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
            <label for="ac">2. Escribe el código de 6 dígitos que muestra la app</label><input id="ac" type="text" inputmode="numeric" maxlength="6" required autocomplete="one-time-code">
            <div class="acciones"><button type="submit">Confirmar y activar</button></div></form>`;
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

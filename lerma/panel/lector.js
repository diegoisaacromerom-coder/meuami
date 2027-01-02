// Lee el texto de un PDF en el navegador (con pdf.js alojado en el propio sitio)
// y sugiere título, fecha, tipo, quién lo emite y una descripción. Nada sale del
// navegador: solo es una ayuda para llenar la ficha, que la persona revisa.
(function (raiz) {
  "use strict";
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const dos = (n) => String(n).padStart(2, "0");

  // Carpeta de este archivo, para encontrar pdf.js a su lado.
  const AQUI = (typeof document !== "undefined" && document.currentScript) ? document.currentScript.src.replace(/[^/]*$/, "") : "";
  let pdfjs = null;
  async function cargarPdfjs(base) {
    if (pdfjs) return pdfjs;
    base = base || AQUI;
    const m = await import(base + "vendor/pdfjs/pdf.min.mjs");
    m.GlobalWorkerOptions.workerSrc = base + "vendor/pdfjs/pdf.worker.min.mjs";
    pdfjs = m;
    return m;
  }

  // Devuelve las líneas de texto de las primeras páginas, en orden de lectura.
  async function lineasPDF(datos, opciones) {
    const o = opciones || {};
    const lib = o.pdfjs || await cargarPdfjs(o.base);
    const doc = await lib.getDocument({ data: datos, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
    const paginas = Math.min(doc.numPages, o.paginas || 3);
    const lineas = [];
    for (let p = 1; p <= paginas; p++) {
      const pag = await doc.getPage(p);
      const tc = await pag.getTextContent();
      const filas = new Map();
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = Math.round(it.transform[5] / 3) * 3;
        if (!filas.has(y)) filas.set(y, []);
        filas.get(y).push({ x: it.transform[4], s: it.str });
      }
      [...filas.entries()].sort((a, b) => b[0] - a[0]).forEach(([, f]) => {
        const t = f.sort((a, b) => a.x - b.x).map((x) => x.s).join(" ").replace(/\s+/g, " ").trim();
        if (t) lineas.push(t);
      });
    }
    const total = doc.numPages;
    await doc.destroy();
    return { lineas, paginas: total };
  }

  // Quita encabezados repetidos de publicaciones (p. ej. "42 SEMANARIO DE LA UAM 23•11•2026").
  const esEncabezado = (l) => /^\d{1,3}\s+semanario\b|semanario de la uam\s+[\d•.\/-]+(\s+\d{1,3})?$/i.test(l) || /^p[aá]gina\s+\d+/i.test(l) || /^\d{1,3}$/.test(l.trim());

  // Fechas en español: "4 DE DICIEMBRE DE 2026", "16, 17, 19 Y 21 DE NOVIEMBRE DE 2026" (toma el último día).
  function fechas(texto) {
    const out = [];
    const re = new RegExp("((?:\\d{1,2}\\s*(?:,|y|e)\\s*)*\\d{1,2})\\s+de\\s+(" + MESES.join("|") + ")\\s+(?:de|del)\\s+(\\d{4})", "gi");
    let m;
    const t = norm(texto);
    while ((m = re.exec(t))) {
      const dias = m[1].match(/\d{1,2}/g).map(Number);
      const d = dias[dias.length - 1], mes = MESES.indexOf(m[2]) + 1, a = +m[3];
      if (d >= 1 && d <= 31) out.push({ iso: `${a}-${dos(mes)}-${dos(d)}`, pos: m.index, frase: t.slice(Math.max(0, m.index - 60), m.index) });
    }
    const re2 = /\b(\d{1,2})\s*[•.\/-]\s*(\d{1,2})\s*[•.\/-]\s*(20\d{2})\b/g;
    while ((m = re2.exec(t))) {
      const d = +m[1], mes = +m[2];
      if (d >= 1 && d <= 31 && mes >= 1 && mes <= 12) out.push({ iso: `${m[3]}-${dos(mes)}-${dos(d)}`, pos: m.index, frase: "", numerica: true });
    }
    return out;
  }

  const capitalizar = (t) => {
    const menores = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "o", "a", "en", "para", "por", "con", "al", "sobre"]);
    const siglas = new Set(["UAM", "UEA", "SEP", "SECIHTI", "CBS", "CBI", "CSH", "CAD", "CNI", "CCD", "DCBS"]);
    return t.toLowerCase().split(/\s+/).map((w, i) => {
      const up = w.toUpperCase();
      if (siglas.has(up.replace(/[^A-ZÁÉÍÓÚÑ]/g, ""))) return up;
      if (i > 0 && menores.has(w)) return w;
      return i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w;
    }).join(" ").replace(/\b(colegio|consejo) (académico|divisional)\b/gi, (x) => x.replace(/\b\w/g, (c) => c.toUpperCase()));
  };
  // Cambia "la alumna Nombre Apellido" por "una alumna", para no publicar nombres por descuido.
  const quitarNombres = (t) => t.replace(/\b(la|el)\s+(alumna|alumno|profesora|profesor|trabajadora|trabajador|compañera|compañero)\s+(?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s*){2,5}/g,
    (x, art, rol) => (art === "la" ? "una " : "un ") + rol + " ").replace(/\s+,/g, ",");
  const recortar = (t, n) => t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t;

  const EMISORES = [
    [/colegio acad[eé]mico/i, "Colegio Académico de la UAM"],
    [/consejo acad[eé]mico[^.\n]{0,40}unidad lerma|unidad lerma[^.\n]{0,60}consejo acad[eé]mico/i, "Consejo Académico de la Unidad Lerma"],
    [/consejo acad[eé]mico/i, "Consejo Académico"],
    [/consejo divisional/i, "Consejo Divisional"],
    [/rector[ií]a general/i, "Rectoría General"],
    [/rector[ií]a de (la )?unidad/i, "Rectoría de Unidad"],
    [/secretar[ií]a general/i, "Secretaría General"],
    [/asamblea/i, "Asamblea"],
    [/patronato/i, "Patronato"],
    [/junta directiva/i, "Junta Directiva"],
  ];
  const TIPOS = [
    ["acuerdo", /\bacuerdos?\b/], ["minuta", /\bminuta\b/], ["oficio", /\boficio\b/], ["pliego", /\bpliego\b/],
    ["pronunciamiento", /\bpronunciamiento\b/], ["comunicado", /\bcomunicado\b/], ["aviso", /\baviso\b/],
    ["convocatoria", /\bconvocatoria\b/], ["acta", /\bacta\b/], ["dictamen", /\bdictamen\b/], ["informe", /\binforme\b/],
  ];

  function sugerir(lineas, nombreArchivo, tiposSeccion) {
    const L = (lineas || []).filter((l) => !esEncabezado(l));
    const texto = L.join("\n");
    const t = norm(texto), cabeza = norm(L.slice(0, 14).join(" ")), archivo = norm(nombreArchivo || "");
    const s = { titulo: "", fecha: "", tipo: "", de: "", descripcion: "", revisar: [] };

    // Título
    const mSes = cabeza.match(/acuerdos? del (colegio academico|consejo academico|consejo divisional)[^]*?sesion (?:numero |no\.? ?)?(\d{1,4})(\s*\((urgente|ordinaria|extraordinaria)\))?/);
    if (mSes) {
      const org = { "colegio academico": "Colegio Académico", "consejo academico": "Consejo Académico", "consejo divisional": "Consejo Divisional" }[mSes[1]];
      s.titulo = `Acuerdos del ${org}, sesión ${mSes[2]}${mSes[4] ? ` (${mSes[4]})` : ""}`;
    } else {
      const cand = L.slice(0, 12).find((l) => l.length >= 12 && l.length <= 160 && !/^(a la|al|a los|a las)\b/i.test(l) && !/^\d/.test(l) && (l === l.toUpperCase() || /^(minuta|acta|oficio|comunicado|pronunciamiento|acuerdo|convocatoria)/i.test(l)));
      if (cand) s.titulo = capitalizar(cand.replace(/[.:]+$/, ""));
      else if (nombreArchivo) s.titulo = capitalizar(nombreArchivo.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim());
    }

    // Fecha: la de "celebrada…" si la hay; si no, la primera que aparezca.
    const fs = fechas(texto);
    const cel = fs.find((f) => /celebrad|reunid|realizad|sesion/.test(f.frase)) || fs.find((f) => !f.numerica) || fs[0];
    if (cel) s.fecha = cel.iso;

    // Tipo: el primero de la sección que aparezca en el título, el archivo o el principio del texto.
    const lista = (tiposSeccion || []).map((x) => [x, norm(x)]);
    const buscado = norm(s.titulo) + " " + archivo + " " + cabeza;
    for (const [clave, re] of TIPOS) {
      if (!re.test(buscado)) continue;
      const hit = lista.find(([, n]) => n.startsWith(clave) || n.includes(clave));
      if (hit) { s.tipo = hit[0]; break; }
    }
    if (!s.tipo && lista.length) s.tipo = (lista.find(([, n]) => n === "documento") || lista[0])[0];

    // Quién lo emite
    for (const [re, nombre] of EMISORES) if (re.test(L.slice(0, 20).join(" ")) || re.test(texto.slice(-600))) { s.de = nombre; break; }

    // Descripción
    const acuerdos = [];
    for (let i = 0; i < L.length; i++) {
      const m = L[i].match(/^acuerdo\s+(\d{1,4}\.\d{1,3})\s*[:.-]?\s*(.*)$/i);
      if (!m) continue;
      let cuerpo = m[2] || "";
      for (let j = i + 1; j < L.length && cuerpo.length < 260; j++) {
        if (/^(acuerdo|nota)\s*:?\s*\d/i.test(L[j]) || /^atentamente/i.test(L[j])) break;
        // Un renglón que empieza con mayúscula después de una palabra en minúscula suele ser
        // el inicio del cuerpo, no la continuación del título del acuerdo.
        const ultima = (cuerpo.trim().split(/\s+/).pop() || "");
        if (cuerpo.length >= 30 && /^[A-ZÁÉÍÓÚÑ¿«"“]/.test(L[j]) && /^[a-záéíóúñ]/.test(ultima) && !/^(de|del|la|las|el|los|y|e|a|al|en|por|para|que|con|su|sus)$/.test(ultima)) break;
        cuerpo += " " + L[j];
        if (/[.:]$/.test(L[j]) && cuerpo.length > 60) break;
      }
      cuerpo = cuerpo.replace(/\s+/g, " ").trim().replace(/:$/, ".");
      if (/^aprobaci[oó]n del orden del d[ií]a/i.test(cuerpo)) continue;
      const r = recortar(quitarNombres(cuerpo).replace(/\.$/, ""), 240);
      acuerdos.push(`Acuerdo ${m[1]}: ${r}${r.endsWith("…") ? "" : "."}`);
    }
    const enc = norm(L.slice(0, 10).join(" "));
    const mCel = enc.match(/celebrad[ao]s?\s+(el|los)\s+(?:dias?\s+)?(.+?\d{4})(?:,?\s+en\s+(modalidad(?:es)?\s+[a-z ,y]+?))?(?=\s+acuerdo\b|\s*$)/);
    const intro = mCel ? `Sesión celebrada ${mCel[1] === "los" ? "los días" : "el día"} ${mCel[2].replace(/\s+/g, " ").trim()}${mCel[3] ? ", en " + mCel[3].trim() : ""}.` : "";
    if (acuerdos.length) {
      s.descripcion = recortar((intro ? intro + " " : "") + acuerdos.join(" "), 1200);
    } else {
      const cuerpo = L.filter((l) => l.length > 40 && l !== l.toUpperCase()).join(" ").replace(/\s+/g, " ");
      const frases = cuerpo.match(/[^.!?]+[.!?]/g) || [];
      s.descripcion = recortar(frases.slice(0, 3).join(" ").trim() || cuerpo, 600);
    }
    s.descripcion = s.descripcion.replace(/\b(\w)/, (c) => c.toUpperCase());

    // Avisos para revisar a mano
    if (/\b(alumna|alumno|profesora|profesor|dra\.|dr\.|mtra\.|mtro\.|lic\.|ing\.|c\.)\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+/.test(s.descripcion)) s.revisar.push("La descripción parece incluir el nombre de una persona: quítalo.");
    if (/\b(alumna|alumno|profesora|profesor|dra\.|dr\.|mtra\.|mtro\.|lic\.)\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s+[A-ZÁÉÍÓÚÑ]/.test(texto)) s.revisar.push("El documento trae nombres de personas. Decide si lo publicas completo.");
    if (!s.fecha) s.revisar.push("No encontré la fecha: escríbela.");
    return s;
  }

  raiz.LectorDocs = { lineasPDF, sugerir, fechas, norm };
})(typeof window !== "undefined" ? window : globalThis);

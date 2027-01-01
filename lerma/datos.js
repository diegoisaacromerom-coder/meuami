/* Contenido de respaldo del micrositio de Lerma.
   Cuando el servidor esté conectado (lerma/config.js), todo se publica desde
   el panel (meuami.org/lerma/panel/) y este archivo solo se usa si el servidor
   no responde. Mientras tanto, para publicar algo nuevo solo se agrega una entrada a la lista que
   corresponda; el diseño no se toca. Las fechas van como "AAAA-MM-DD"
   para que el orden y los filtros funcionen solos.

   Reglas del sitio (el repositorio es público):
   - Nada de datos personales: ni nombres de compañeras y compañeros, ni
     correos, ni teléfonos. A las autoridades se les nombra por su cargo.
   - Los PDF e imágenes van en /lerma/docs/ y se suben ya sin metadatos.

   COMUNICADO
   {fecha:"2027-01-05", tipo:"Comunicado de asamblea", de:"Asamblea General Estudiantil",
    titulo:"…", texto:"Párrafo 1.\n\nPárrafo 2.", archivo:"docs/comunicado-2027-01-05.pdf"}
   tipo: "Comunicado de asamblea", "Comunicado institucional", "Pronunciamiento" o "Aviso".
   archivo es opcional (PDF o imagen del comunicado original).

   DOCUMENTO O MINUTA
   {fecha:"2027-01-05", tipo:"Minuta", titulo:"…", resumen:"…", archivo:"docs/minuta-2027-01-05.pdf"}
   tipo: "Minuta", "Oficio", "Pliego", "Acuerdo" o "Documento".
*/

window.LERMA = {
  nombre: "Lerma",
  revisado: "2027-01-01",

  comunicados: [
  ],

  documentos: [
  ]
};

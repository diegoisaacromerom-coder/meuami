// Configuración del micrositio de Lerma (la usan la página pública y el panel).
// SERVIDOR: dirección del Worker "lerma-meuami" ya desplegado, sin diagonal final,
//   por ejemplo "https://lerma-meuami.TU-SUBDOMINIO.workers.dev".
// Mientras esté vacío, la página pública muestra lo que haya en datos.js y el
// panel dice que falta configurar el servidor.
// Aquí nunca van contraseñas, SECRETO ni CLAVE_INSTALACION: este archivo es público.
window.LERMA_CONFIG = {
  SERVIDOR: "https://lerma-meuami.diego-isaac-romero-m.workers.dev",
};

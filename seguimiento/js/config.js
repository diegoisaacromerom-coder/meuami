// Configuración del micrositio.
// SERVIDOR: dirección del Worker de Cloudflare que guarda los datos, por ejemplo
//   "https://seguimiento-meuami.TU-SUBDOMINIO.workers.dev" (sin diagonal final).
// Mientras esté vacío, el sitio muestra "en configuración" o, si PERMITIR_DEMO es true,
// abre en modo demostración (todo se guarda solo en este navegador).
window.CONFIG = {
  SERVIDOR: "https://seguimiento-meuami.diego-isaac-romero-m.workers.dev",
  NOMBRE_SITIO: "Seguimiento de la mesa · Ejes 2 y 3",
  ORGANIZACION: "Movimiento Estudiantil UAM-I",
  // true solo para probar en tu computadora; en el dominio público, false.
  PERMITIR_DEMO: false,
  // Puntos que no se muestran en el sitio (siguen guardados en la base).
  PUNTOS_OCULTOS: ["3.2", "3.3", "3.5"],
};

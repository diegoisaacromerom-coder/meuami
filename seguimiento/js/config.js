// Configuración del micrositio.
// 1. Copia aquí la "Project URL" y la "anon public key" de tu proyecto de Supabase
//    (Project Settings > API). La clave anon es pública por diseño: la seguridad
//    la dan las reglas de acceso (RLS) del archivo supabase/schema.sql.
// 2. Mientras SUPABASE_URL esté vacío, el sitio funciona en MODO DEMOSTRACIÓN:
//    guarda todo solo en este navegador y no pide contraseña real.
window.CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  NOMBRE_SITIO: "Seguimiento de la mesa · Ejes 2 y 3",
  ORGANIZACION: "Movimiento Estudiantil UAM-I",
  // Minutos que dura un enlace de descarga de un documento.
  MINUTOS_ENLACE: 5,
  // true: sin servidor configurado, el sitio abre en modo demostración (solo para probar en tu computadora).
  // false: sin servidor configurado, muestra "en configuración". Úsalo así en el dominio público.
  PERMITIR_DEMO: false,
};

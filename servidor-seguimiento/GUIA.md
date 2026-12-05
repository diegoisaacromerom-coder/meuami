# Cómo activar el micrositio de seguimiento

La página ya está publicada en **https://meuami.org/seguimiento/**. Falta su servidor, que vive en Cloudflare, en la misma cuenta del servidor del inventario. Es otro Worker, otra base y otro almacén: no toca nada de lo que ya funciona.

Tiempo: unos 10 minutos. Costo: cero. Los archivos van en Workers KV (1 GB gratis, sin tarjeta, hasta 25 MB por archivo). Si más adelante hace falta más espacio, se activa R2 (10 GB gratis; Cloudflare pide un método de pago) sin perder nada; ver al final.

## 1. Despliega el servidor con el botón

Abre esta dirección con la sesión de Cloudflare del movimiento:

    https://deploy.workers.cloudflare.com/?url=https://github.com/diegoisaacromerom-coder/meuami/tree/main/servidor-seguimiento

Cloudflare:

- copia el servidor a tu cuenta de GitHub (te pide autorizar la primera vez);
- crea solos la base **D1 `seguimiento`** y el almacén de archivos **KV**, y los enlaza;
- te pide dos **secretos**. Escríbelos y anótalos en tu gestor de contraseñas:
  - `SECRETO`: una frase larga, cinco o seis palabras sin relación entre sí. Protege las contraseñas y firma los enlaces de descarga. **No se cambia después**: si cambia, todas las cuentas tendrían que restablecerse.
  - `CLAVE_INSTALACION`: otra frase distinta. Solo sirve para crear la primera cuenta de administración.

## 2. Comprueba que responde

Al terminar, Cloudflare muestra la dirección del Worker, algo como:

    https://seguimiento-meuami.TU-SUBDOMINIO.workers.dev

Ábrela con `/api/estado` al final. Debe responder:

    {"ok":true,"instalado":false,"archivos":"kv","tope_mb":25,"secreto":true}

- `archivos: null` → falta enlazar el almacén (ver "Si el botón no funciona", paso 4).
- `secreto: false` → falta el secreto `SECRETO` o tiene menos de 20 caracteres.

## 3. Conecta la página con el servidor

En el repositorio `meuami`, edita `seguimiento/js/config.js` y pon la dirección del paso 2:

```js
SERVIDOR: "https://seguimiento-meuami.TU-SUBDOMINIO.workers.dev",
```

Guarda (commit). GitHub Pages lo publica en uno o dos minutos. O pásale la dirección a quien administra el repositorio.

## 4. Crea tu cuenta de administración

1. Instala en tu teléfono una app de autenticación: Aegis o 2FAS (recomendadas) o Google Authenticator.
2. Abre **https://meuami.org/seguimiento/**. Como no hay cuentas, te pide la **clave de instalación**.
3. Elige usuario (sin tu nombre), alias y contraseña de al menos 12 caracteres.
4. Escanea el código QR con la app y escribe el código de 6 dígitos.

Listo: ya estás dentro con rol de administración. Desde ese momento la clave de instalación deja de servir; si quieres, borra el secreto `CLAVE_INSTALACION` en Cloudflare (Settings → Variables and Secrets).

## 5. Carga las clasificaciones y resúmenes

En **Mi cuenta → Importar clasificaciones y resúmenes**, pega el contenido de `puntos_privado.json` (viene en el zip, no en el repositorio público).

## 6. Invita a compañeras y compañeros

En **Mi cuenta → Invitar a alguien**, elige el rol y crea el enlace. Cada enlace:

- sirve para una sola persona y una sola vez;
- caduca en 72 horas;
- se manda por un canal seguro (Signal o en persona), nunca por un grupo.

La persona abre el enlace, elige usuario, alias y contraseña, y carga su app de códigos.

Roles: **Lectura** ve todo y anota. **Edición** además sube archivos y actualiza puntos, compromisos y sesiones. **Administración** además invita, asigna roles, restablece cuentas y borra. Que haya al menos dos personas de administración, para que nadie quede fuera si una pierde su teléfono.

**Si alguien olvida su contraseña o pierde el teléfono:** en Mi cuenta → Integrantes, botón **Enlace para restablecer**. Al usarlo, elige contraseña nueva y vuelve a cargar la app; sus sesiones abiertas se cierran.

**Si alguien deja de participar:** botón **Desactivar**. Pierde el acceso de inmediato; sus anotaciones se conservan.

## 7. Carga inicial de documentos (opcional)

Para subir de una vez las carpetas de los ejes, desde una computadora de confianza con Node 18 o superior:

```bash
cd herramientas
node carga_inicial.mjs "../Eje2_documentos_por_punto" --eje 2 --prueba      # muestra qué haría
node carga_inicial.mjs "../Eje2_documentos_por_punto" --eje 2 --servidor https://seguimiento-meuami.TU-SUBDOMINIO.workers.dev
```

Te pide tu usuario, contraseña y código. Las carpetas que empiezan con número de punto (`2.04_...`, `3.1_...`) se asignan a ese punto. Todo entra como uso interno. Se omiten archivos de más de 25 MB (50 MB con R2) y los que ya existen con el mismo nombre en el mismo punto. Antes, quita los datos de autor de los PDF (ver `SEGURIDAD.md`).

## Si el botón no funciona

El camino a mano, igual que en la guía del inventario:

1. **Storage & Databases → D1 SQL Database → Create**, nómbrala `seguimiento`.
2. **Storage & Databases → Workers KV → Create**, nómbralo `seguimiento-archivos`.
3. **Compute (Workers) → Create → Start with Hello World → Deploy**, nómbralo `seguimiento-meuami`. Luego **Edit code**, borra todo, pega el contenido de `servidor-seguimiento/src/index.js` y publica.
4. **Settings → Bindings → Add**:
   - D1 database: variable `DB`, base `seguimiento`.
   - KV namespace: variable `ARCHIVOS_KV`, namespace `seguimiento-archivos`.
5. **Settings → Variables and Secrets → Add**, tipo **Secret**: `SECRETO` y `CLAVE_INSTALACION`.

Las tablas se crean solas la primera vez que alguien llama al servidor.

## Más espacio: pasar a R2

Cuando 1 GB se quede corto o haga falta subir archivos de hasta 50 MB:

1. **R2 Object Storage** → activar (Cloudflare pide un método de pago; dentro de 10 GB no cobra) → **Create bucket** `seguimiento-archivos`.
2. En el Worker: **Settings → Bindings → Add → R2 bucket**, variable `ARCHIVOS`, bucket `seguimiento-archivos`.

Los archivos nuevos irán a R2 y los ya subidos se siguen leyendo de KV. No hay que mover nada.

## Respaldos

D1 guarda siete días de historia en el plan gratuito y se puede volver a un punto anterior (Time Travel). Además, una vez al mes conviene exportar la base (**D1 → seguimiento → Backups** o `npx wrangler d1 export seguimiento --remote --output respaldo.sql`) y guardarla cifrada fuera de Cloudflare.

## Para trabajar en el código

```
cd servidor-seguimiento
npm install
cp .dev.vars.example .dev.vars      # secretos de prueba
npm run local                        # servidor en http://localhost:8787
npm run prueba                       # 46 pruebas contra ese servidor (base vacía)
```

Para probar la página contra el servidor local, sirve la carpeta `seguimiento/` con `python3 -m http.server 8765` y pon `SERVIDOR: "http://localhost:8787"` en `config.js` (sin subir ese cambio).

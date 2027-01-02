# Cómo activar las cuentas del micrositio de Lerma

La página pública ya está en **https://meuami.org/lerma/** y el panel en **https://meuami.org/lerma/panel/**. Falta su servidor, que vive en Cloudflare, en la misma cuenta del movimiento de Iztapalapa. Es otro Worker, otra base y otro almacén: no toca el inventario ni el seguimiento.

Tiempo: unos 10 minutos. Costo: cero. Los archivos van en Workers KV (1 GB gratis, sin tarjeta, hasta 25 MB por archivo).

## Qué hace

- **Cuentas**: usuario (sin nombre real), contraseña y, si la persona quiere, app de códigos. Nadie se registra solo: se entra con un enlace de invitación.
- **Secciones**: arranca con *Comunicados* y *Documentos*, las dos públicas. Si hace falta una agenda de actividades, se crea una sección con formato «Agenda». La administración crea más, cada una **pública** (sale en meuami.org/lerma) o **interna** (nunca sale; solo la ven las cuentas con permiso).
- **Permisos por sección**, que da la administración a cada cuenta:
  - **Ver**: leer la sección (las públicas las ve cualquiera).
  - **Subir y publicar**: crear entradas y adjuntar archivos; editar y borrar las propias. En una sección pública lo subido **se publica de inmediato**.
  - **Editar ajenas** y **Borrar ajenas**: sobre lo que subieron otras cuentas.
- **Administración**: todo lo anterior en todas las secciones, más crear secciones, invitar, cambiar permisos, desactivar cuentas y ver el historial.
- Las fotos se limpian en el navegador antes de subirse (sin ubicación ni datos de cámara). La página pública no muestra quién subió cada cosa.

## 1. Despliega el servidor con el botón

Abre esta dirección con la sesión de Cloudflare del movimiento:

    https://deploy.workers.cloudflare.com/?url=https://github.com/diegoisaacromerom-coder/meuami/tree/main/servidor-lerma

Cloudflare:

- copia el servidor a tu cuenta de GitHub (te pide autorizar la primera vez);
- crea solos la base **D1 `lerma`** y el almacén **KV**, y los enlaza;
- te pide dos **secretos**. Escríbelos y guárdalos en tu gestor de contraseñas:
  - `SECRETO`: una frase larga, cinco o seis palabras sin relación entre sí. **Usa una distinta a la de Iztapalapa.** No se cambia después: si cambia, todas las cuentas tendrían que restablecerse.
  - `CLAVE_INSTALACION`: otra frase distinta. Solo sirve para crear la primera cuenta de administración.

## 2. Comprueba que responde

Cloudflare muestra la dirección del Worker, algo como `https://lerma-meuami.TU-SUBDOMINIO.workers.dev`. Ábrela con `/api/estado` al final. Debe responder:

    {"ok":true,"instalado":false,"archivos":"kv","tope_mb":25,"secreto":true}

- `archivos: null` → falta enlazar el almacén (ver "Si el botón no funciona").
- `secreto: false` → falta `SECRETO` o tiene menos de 20 caracteres.

## 3. Conecta la página con el servidor

En el repositorio `meuami`, edita `lerma/config.js`:

```js
SERVIDOR: "https://lerma-meuami.TU-SUBDOMINIO.workers.dev",
```

Guarda (commit). GitHub Pages lo publica en uno o dos minutos. Desde ese momento la página pública lee del servidor; si el servidor no respondiera, muestra lo que haya en `lerma/datos.js`.

## 4. Crea la primera cuenta de administración

1. Abre **https://meuami.org/lerma/panel/#instalar**.
2. Escribe la **clave de instalación**.
3. Elige usuario (sin tu nombre), alias y contraseña de al menos 12 caracteres.
4. Ya dentro, ve a **Mi cuenta → App de códigos → Activar** y escanea el QR con Aegis, 2FAS o Google Authenticator.

Desde ese momento la clave de instalación deja de servir; puedes borrar el secreto `CLAVE_INSTALACION` en Cloudflare (Settings → Variables and Secrets).

## 5. Invita a las personas de Lerma

En **Cuentas y permisos → Invitar a alguien**, marca los permisos en cada sección y crea el enlace. Cada enlace sirve una vez, caduca en 72 horas y se manda por un canal privado (Signal o en persona), nunca en un grupo. Los permisos se pueden cambiar después con el botón **Permisos** de cada cuenta.

Conviene que haya **dos cuentas de administración** de Lerma, para que nadie quede fuera si una pierde el teléfono. Si Lerma va a administrar su propio sitio, dales administración y, si quieres, desactiva después la tuya.

- **Olvidó su contraseña o perdió el teléfono**: botón **Enlace de contraseña**. Al usarlo pone una nueva; sus sesiones se cierran y se quita su app de códigos.
- **Dejó de participar**: botón **Desactivar**. Pierde el acceso de inmediato; lo que subió se queda.

## Si el botón no funciona

1. **Storage & Databases → D1 SQL Database → Create**, nómbrala `lerma`.
2. **Storage & Databases → Workers KV → Create**, nómbralo `lerma-archivos`.
3. **Compute (Workers) → Create → Start with Hello World → Deploy**, nómbralo `lerma-meuami`. Luego **Edit code**, borra todo, pega el contenido de `servidor-lerma/src/index.js` y publica.
4. **Settings → Bindings → Add**: D1 database con variable `DB` y base `lerma`; KV namespace con variable `ARCHIVOS_KV` y namespace `lerma-archivos`.
5. **Settings → Variables and Secrets → Add**, tipo **Secret**: `SECRETO` y `CLAVE_INSTALACION`.

Las tablas y las dos secciones iniciales se crean solas la primera vez que alguien llama al servidor.

## Más espacio: pasar a R2

Crea un bucket R2 `lerma-archivos` (Cloudflare pide un método de pago; dentro de 10 GB no cobra) y enlázalo en el Worker con la variable `ARCHIVOS`. Los archivos nuevos irán a R2 (hasta 50 MB) y los ya subidos se siguen leyendo de KV.

## Respaldos

D1 guarda siete días de historia (Time Travel). Una vez al mes, exporta la base (`npx wrangler d1 export lerma --remote --output respaldo-lerma.sql`) y guárdala cifrada fuera de Cloudflare.

## Para trabajar en el código

```
cd servidor-lerma
npm install
cp .dev.vars.example .dev.vars      # secretos de prueba
npm run local                        # servidor en http://localhost:8788
npm run prueba                       # 86 pruebas contra ese servidor (base vacía)
```

Para probar el panel contra el servidor local, sirve la raíz del repositorio con `python3 -m http.server 8090`, pon `SERVIDOR: "http://localhost:8788"` en `lerma/config.js` (sin subir ese cambio) y abre `http://localhost:8090/lerma/panel/#instalar`.

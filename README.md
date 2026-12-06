# Mis Finanzas

Aplicación web para registrar y analizar finanzas personales: ingresos, gastos, tarjeta débito y tarjeta de crédito. Incluye gráficos, presupuestos, metas de ahorro y recomendaciones automáticas. Funciona en el computador y en el celular, donde se puede instalar como una app.

> **Tus datos no están en este repositorio.** El código vive en GitHub. Los movimientos se guardan en tu base de datos privada de Supabase, protegidos con tu usuario y contraseña. El repositorio no incluye archivos Excel, CSV ni llaves.

## Qué hace

| Sección | Para qué sirve |
|---|---|
| **Inicio** | Resumen del mes: ingresos, gastos, ahorro, saldo del débito, deuda de la tarjeta, recomendaciones y presupuestos. |
| **Movimientos** | Registrar, editar, duplicar y eliminar movimientos. Buscar y filtrar por mes, cuenta, tipo y categoría. Exportar a Excel o CSV. Importar el extracto del banco. Bandeja "Por categorizar". |
| **Análisis** | Mes, trimestre, año o un rango, con débito, crédito o ambas. Filtros por grupo y categoría. Gráficos de ingresos vs gastos, tendencia, distribución, gasto acumulado, día de la semana y top de comercios. Tabla resumen y recomendaciones. |
| **Tarjeta de crédito** | Deuda, cupo disponible, ciclo de corte, fecha de pago, intereses del año y evolución de la deuda. |
| **Presupuestos** | Límite mensual por categoría, con alertas al 80% y al 100%. |
| **Metas de ahorro** | Proyección con interés compuesto: cuándo llegas a la meta y cuánto ahorrar por mes. |
| **Categorías y conceptos** | Crear, editar y eliminar categorías y grupos. Catálogo de conceptos guardados: editar y combinar duplicados. |
| **Configuración** | Cuentas, ajuste de saldo contra el banco, movimientos recurrentes, importación del Excel y respaldo. |

**Tipos de movimiento**

- **Ingreso**
- **Gasto**
- **Pago tarjeta:** pasa dinero del débito a la tarjeta de crédito. No cuenta como gasto, porque las compras ya se registraron en la tarjeta. Así no se cuentan dos veces.

**Categorías.** Son las mismas de los dropdowns de tu Excel, organizadas en grupos (Vivienda, Transporte, Alimentación…). Puedes crear las que necesites en *Categorías y conceptos*. Si creas un grupo con la clasificación **"Ahorro / inversión"**, sus movimientos (por ejemplo, transferencias a una cuenta de ahorro) no cuentan como gasto de consumo y se muestran aparte.

**Categorización que aprende.** Cada vez que guardas o corriges la categoría de un concepto ("D1 Amsterdam" → Mercado), la app lo recuerda y la sugiere la próxima vez, también al importar extractos.

---

## Puesta en marcha (una sola vez, unos 15 minutos)

### 1. Crear la base de datos en Supabase (gratis)

1. Entra a <https://supabase.com> y crea una cuenta.
2. Haz clic en **New project**.
   - Nombre: `mis-finanzas`.
   - Región: la más cercana, por ejemplo *East US*.
   - Inventa una contraseña de base de datos y guárdala.
3. Cuando el proyecto esté listo, abre **SQL Editor → New query**. Pega todo el contenido del archivo [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**. Debe decir *Success*.
4. Ve a **Project Settings → API** y copia dos valores:
   - **Project URL**, que se ve como `https://xxxx.supabase.co`.
   - La llave **anon public**, un texto largo. Esta llave es pública por diseño: la seguridad la dan las reglas del paso 3.
5. *(Opcional)* Para que solo tú puedas usar la app: crea tu usuario desde la propia app y luego, en Supabase, desactiva **Authentication → Sign In / Providers → Allow new users to sign up**.

### 2. Probar la app en tu computador

Necesitas [Node.js](https://nodejs.org) versión 20 o superior.

```powershell
npm install
copy .env.example .env
```

Abre `.env`, pega los dos valores del paso 1.4 y ejecuta:

```powershell
npm run dev
```

Abre la dirección que aparece (por ejemplo <http://localhost:5173>). Crea tu cuenta, entra y ve a **Configuración → Importar Excel de finanzas**.

> Si dejas `.env` vacío, la app funciona en **modo local**: guarda los datos solo en ese navegador. Sirve para probar.

### 3. Publicar en GitHub Pages

1. Crea un repositorio en GitHub, por ejemplo `mis-finanzas`, y sube este código. Puede ser público, porque no contiene datos.
2. En el repositorio, ve a **Settings → Secrets and variables → Actions → New repository secret** y crea dos:
   - `VITE_SUPABASE_URL`, con la Project URL.
   - `VITE_SUPABASE_ANON_KEY`, con la llave anon public.
3. Ve a **Settings → Pages → Source** y elige **GitHub Actions**.
4. Cada vez que subas cambios a `main`, la app se publica sola en `https://TU-USUARIO.github.io/mis-finanzas/`.
5. En Supabase, abre **Authentication → URL Configuration** y agrega esa dirección en **Site URL** y en **Redirect URLs**. Así funcionan los correos de confirmación y de recuperación de contraseña.

### 4. Instalar en el celular

Abre la dirección de GitHub Pages en el celular:
- **Android (Chrome):** menú ⋮ → *Instalar app*.
- **iPhone (Safari):** Compartir → *Agregar a inicio*.

---

## Bot de Telegram (opcional)

Le escribes **"Hola"** a tu bot y te pregunta paso a paso, con botones, lo mismo que el formulario de la app: tipo, fecha, concepto, categoría, cuenta, valor y notas. Al confirmar, el movimiento queda guardado en la app. También responde **"saldos"** y **"resumen"**.

El bot es un programa en `supabase/functions/telegram-bot/index.ts` que corre gratis en Supabase. Solo responde a la cuenta de Telegram que conectes desde la app.

1. **Crear el bot:** en Telegram, abre **@BotFather** y envía `/newbot`. Ponle un nombre y un usuario terminado en `bot`. Copia el **token** que te entrega y no lo compartas.
2. **Tablas del bot:** en Supabase abre **SQL Editor → New query**, pega el contenido de [`supabase/telegram.sql`](supabase/telegram.sql) y pulsa **Run**.
3. **Crear la función:** en Supabase ve a **Edge Functions → Deploy a new function → Via Editor**.
   - Nombre: `telegram-bot`.
   - Borra el código de ejemplo y pega todo [`index.ts`](supabase/functions/telegram-bot/index.ts).
   - Pulsa **Deploy**.
   - En la configuración de la función, desactiva **Verify JWT** (o "Enforce JWT verification") y guarda. Telegram no envía esa verificación; el bot usa su propia clave secreta.
4. **Guardar el token:** en **Edge Functions → Secrets** agrega `TELEGRAM_BOT_TOKEN` con el token del paso 1.
5. **Activar:** abre en el navegador `https://<tu-proyecto>.supabase.co/functions/v1/telegram-bot?setup=1`. Debe decir "✅ Bot activado".
6. **Conectar tu Telegram:** en la app ve a **Configuración → Bot de Telegram → Conectar mi Telegram** y envíale al bot el mensaje `/start CÓDIGO` que aparece.
7. **Probar:** escríbele **Hola** al bot.

## Uso mensual recomendado

1. Descarga el extracto del mes (débito y tarjeta) desde la página de tu banco.
2. Ve a **Movimientos → Importar extracto**.
   - La primera vez indicas las columnas; luego la app recuerda el formato.
   - Los duplicados se marcan solos.
3. Revisa **Por categorizar**: confirma las categorías sugeridas o corrígelas. La app aprende de cada corrección.
4. En **Tarjeta de crédito**, usa **Ajustar deuda al banco** si la deuda no coincide exactamente con la del banco.
5. Mira **Análisis** y las recomendaciones del mes.

## Para desarrolladores

```powershell
npm run dev      # servidor local
npm test         # pruebas (Vitest)
npm run build    # compilación de producción en dist/
```

Prueba opcional con el Excel real. El archivo nunca se sube al repositorio.

```powershell
$env:EXCEL_PATH="C:\ruta\TODO.xlsx"; npx vitest run realExcel
```

**Stack:**
- React 19, Vite y TypeScript.
- Tailwind CSS 4.
- Recharts.
- Supabase (Postgres con Row Level Security).
- SheetJS para leer y escribir Excel en el navegador.
- PWA con vite-plugin-pwa.

**Estructura:**
- `src/lib`: lógica pura y probada.
  - `format.ts`: fechas y montos.
  - `rules.ts`: categorización que aprende.
  - `importExcel.ts` e `importBank.ts`: importadores.
  - `analytics.ts`: cálculos.
  - `insights.ts`: recomendaciones.
- `src/pages`: pantallas.
- `src/components`: interfaz reutilizable.
- `src/state`: sesión y datos.
- `supabase/schema.sql`: base de datos.

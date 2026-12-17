# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Restricciones absolutas

Estas reglas no se negocian ni se relajan por conveniencia de una tarea. Ante
cualquier duda sobre si algo cae acá dentro, preguntar antes de actuar.

- **NUNCA** crear, alterar o borrar objetos fuera del esquema `finanzas_py`.
  El proyecto de Supabase se comparte con las apps `vacamanager` e `irp-py`.
- **NUNCA** generar SQL que toque `auth.users`, `auth.identities` ni ningún
  otro objeto del esquema `auth`: es compartido entre las tres apps.
- Todo `.sql` nuevo debe calificar explícitamente el esquema
  (`finanzas_py.tabla`), incluso cuando el `search_path` lo haría innecesario.
- **NUNCA** editar `schema.sql` ni un `.sql` ya corrido en producción.
  Siempre un archivo nuevo e idempotente.
- `SUPABASE_SERVICE_ROLE_KEY` solo en código server-to-server: el cron y
  `/api/avisos/credito-banco` (excepción autorizada por el dueño del repo,
  ver "Notificaciones push"). Nunca en un Client Component ni en ninguna
  variable con prefijo `NEXT_PUBLIC_`.
- No commitear secretos, tokens ni credenciales reales. `.env.example` lleva
  solo nombres de variables, nunca valores.

## Entorno de ejecución del agente

- No hay acceso a las variables de entorno reales.
- Puede haber acceso a Supabase vía el conector MCP. **Se puede ejecutar SQL
  contra la base solo con autorización previa y explícita del dueño del repo,
  pedida en la conversación para ese SQL concreto**; sin eso, no correr
  migraciones, seeds ni consultas. Una autorización no se extiende a otro
  `.sql` ni a otra tarea.
- Al ejecutar con autorización:
  - Correr el `.sql` versionado del repo tal cual (idempotente, dentro de
    una transacción) y verificar después que quedó aplicado.
  - El proyecto correcto es el que tiene el esquema `finanzas_py`:
    confirmarlo con una consulta antes de escribir.
  - Usar `execute_sql`, no `apply_migration`: esta última anota la migración
    en el esquema `supabase_migrations`, fuera de `finanzas_py`.
  - Las restricciones absolutas de arriba siguen valiendo igual.
- Sin autorización, los `.sql` los corre el humano a mano en el SQL Editor de
  Supabase, en orden, al momento de desplegar el código que los necesita.
- El cron diario lo dispara un servicio externo (cron-job.org) contra la URL de
  producción. No se puede ejercitar desde un preview de Vercel ni desde el
  sandbox; los cambios en `/api/cron/*` se verifican por lectura de código y
  recién se prueban en producción.
- Si la tarea agrega un `.sql`, una variable de entorno nueva o un paso en el
  dashboard de Supabase (por ejemplo exponer un esquema), listarlo **al inicio**
  de la descripción del PR bajo el título `PASOS MANUALES ANTES DE MERGEAR`.
  Si el `.sql` ya lo ejecutó el agente con autorización, dejarlo igual en esa
  lista pero marcado como hecho, con la fecha.

## Antes de cerrar cualquier tarea

1. `npm run build` debe pasar. Si falla, arreglarlo antes de abrir el PR.
2. `npm run lint` debe pasar. Con `.eslintrc.json` (`next/core-web-vitals`)
   presente, `next build` también corre el lint, así que un error de lint
   frena el deploy de Vercel, no solo el chequeo local.
3. No hay suite de tests en este repo: la verificación funcional real la hace
   el humano en el deploy preview de Vercel. Por eso el PR debe describir en
   una línea qué mirar y en qué pantalla para dar por bueno el cambio.

## Qué es esto

App de gestión financiera familiar en español: ingresos, gastos, plantillas
mensuales recurrentes, control de un fondo mutuo (con cálculo de interés) y
previsión de saldo a 12 meses.

Antes de modificar reglas de negocio de una pantalla, leer la sección
correspondiente en `README.md`, que documenta las etapas implementadas y las
reglas de cada pantalla y se mantiene actualizado.

## Stack

- Next.js 14 (App Router) + TypeScript + React 18
- Node.js: 24.x
- Tailwind CSS (paleta y fuentes custom en `tailwind.config.js`)
- Supabase (Postgres + Auth con Google OAuth) vía `@supabase/ssr`
- `date-fns` (con locale `es`) para fechas, `recharts` para gráficos, `xlsx` para exportar Excel
- Deploy en Vercel; cron diario disparado por un servicio externo (cron-job.org) contra un endpoint propio
- Notificaciones vía bot de Telegram (HTTP directo a la API de Telegram, sin SDK)

## Comandos

```bash
npm install
npm run dev     # servidor de desarrollo
npm run build   # build de producción
npm run start   # servir el build
npm run lint    # next lint
```

## Supabase: cómo está armado

- **Todo vive en el esquema Postgres `finanzas_py`, nunca en `public`.** El
  proyecto de Supabase se comparte con otras apps (`vacamanager`, `irp-py`);
  el esquema dedicado es lo que evita pisarlas. `auth.users` sí es
  compartido entre apps.
- Los clientes de Supabase (`src/lib/supabase/client.ts` y `server.ts`) fijan
  `db: { schema: 'finanzas_py' }`, así que en el código las tablas se llaman
  sin prefijo (`supabase.from('expense_entries')`, no `finanzas_py.expense_entries`).
- El schema y sus migraciones incrementales viven como archivos `.sql` sueltos
  en `supabase/` (no hay herramienta de migraciones): `schema.sql` es la base,
  y luego `vigencias_plantillas.sql`, `optimizaciones_performance.sql`,
  `reglas_plantilla.sql`, etc. son scripts idempotentes que se corren a mano
  en el SQL Editor de Supabase, en orden, cuando el código que los necesita
  se despliega. Al agregar una tabla o columna nueva, sumar un `.sql` nuevo
  (no editar `schema.sql` retroactivamente) y documentar en el `README.md`
  si es un paso obligatorio antes de deployar.
- Después de crear un schema nuevo hay que agregarlo a mano en el dashboard
  de Supabase (Project Settings → API → "Exposed schemas"); sin eso el
  cliente no puede leer/escribir nada aunque el SQL esté corrido.
- RLS activado en todas las tablas: una función `finanzas_py.auth_account_ids()`
  (`SECURITY DEFINER`) devuelve las cuentas del usuario autenticado, y cada
  policy filtra `account_id in (select finanzas_py.auth_account_ids())`.
  Toda tabla nueva nace con RLS activado y su policy siguiendo ese mismo patrón.
- El alta de la primera cuenta y el vínculo de un segundo Gmail (`linkIdentity`)
  usan funciones `SECURITY DEFINER` (`create_account_for_user`,
  `link_email_to_my_account`) en vez de inserts directos desde el cliente,
  para esquivar un problema de RLS+`RETURNING` en la primera fila de un
  usuario nuevo (ver `src/lib/supabase/onboarding.ts`).

### Modelo de datos (tablas principales)

- `accounts` / `account_users`: una cuenta familiar agrupa varios
  `auth_user_id` (correos Gmail vinculados).
- `payment_methods`, `categories`, `telegram_recipients`: configuración por cuenta.
- `expense_templates` / `income_templates`: plantillas mensuales recurrentes
  (día del mes, monto, método de pago, categoría).
- `expense_template_vigencias` / `income_template_vigencias`: línea de tiempo
  de reglas por plantilla — desde qué período cambia el monto o el estado
  activo/inactivo, sin perder el valor anterior (ver `src/lib/vigencias.ts`).
  Se resuelve tomando la última regla con `desde_periodo <= período`.
- `expense_entries` / `income_entries`: movimientos reales de un período,
  generados desde una plantilla (`template_id`) o cargados como "extra"
  (`es_extra = true`, con `fecha_vencimiento`/`fecha_aplicacion` propia).
  Estados: gasto `pendiente → rescatado → pagado`; ingreso `pendiente → confirmado`.
- `entry_omisiones`: plantillas borradas a mano en un período dado, para que
  la regeneración automática no las vuelva a crear.
- `period_generations`: marca qué períodos ya generaron sus movimientos desde
  plantillas, para no repetir el trabajo en cada visita a `/mes-actual`.
- `fund_initial_balance`, `fund_balance_checks`, `fund_movements`: saldo
  inicial del fondo mutuo, controles de saldo informado (de los que se infiere
  el interés generado) y el libro mayor de movimientos confirmados
  (`tipo`: `ingreso | egreso | interes | saldo_inicial`).

## Arquitectura y convenciones del código

### Convención de nombres

El repo tiene una mezcla histórica (`expense_entries` junto a `entry_omisiones`,
`es_extra`, `desde_periodo`). No renombrar lo existente. Para código nuevo:

- Nombres de tablas y entidades: **inglés** (`expense_entries`, `fund_movements`).
- Atributos que nombran un concepto propio del dominio y no tienen equivalente
  natural en inglés: **español** (`vigencias`, `es_extra`, `desde_periodo`).
- Valores de estado en base de datos: **español**, como los existentes
  (`pendiente`, `rescatado`, `pagado`, `confirmado`).
- Todo texto visible al usuario, mensajes de error y contenido de las
  notificaciones de Telegram: **español**.
- Ante la duda en una tabla ya existente, imitar el estilo de las columnas
  vecinas antes que aplicar la regla general.

### Ciclo de facturación 27→26 (no el mes calendario)

Concepto central de toda la app: los períodos van del día 27 de un mes al 26
del siguiente, y se **nombran por el mes en que terminan** (el ciclo
27/jul–26/ago es "agosto"). Toda la lógica de fechas vive en `src/lib/period.ts`
(`getInicioPeriodoActual`, `getFinPeriodo`, `fechaDeEntry`, `ordenDiaPeriodo`,
`estaVencido`, etc.) — usar siempre esas funciones en vez de reimplementar
cálculos de fecha/período a mano.

### Server Actions como capa de negocio

No hay API REST propia para las mutaciones del CRUD principal: las páginas
(Server Components async) leen directo de Supabase, y las escrituras van en
Server Actions (`'use server'`) centralizadas en `src/lib/actions/entries.ts`,
compartidas entre `/mes-actual` y `/extras`. Los `<form action={...}>` pasan
un campo oculto `_path` para que la Server Action sepa qué ruta revalidar
con `revalidatePath`. Los endpoints en `src/app/api/*` son solo para lo que
un Server Action no puede cubrir: el callback de OAuth, el cron diario
(autenticado con `CRON_SECRET` por header o query param) y descargas de
archivos (Excel/CSV).

### Regla del fondo: la plata sale al "rescatar", no al "pagar"

El movimiento de egreso en `fund_movements` se crea la primera vez que un
gasto llega a `rescatado` o `pagado` (lo que pase primero) — es cuando la
plata realmente sale del fondo mutuo. Revertir a `pendiente` borra ese
movimiento. Mismo patrón simétrico para ingresos con `confirmado`. Cualquier
cambio de estado que toque el fondo debe revalidar también `/` y `/fondo`
además de la página de origen (ver `revalidarMesActual` en `entries.ts`).

Excepción deliberada: un ingreso **extra** con fecha futura que se confirma
antes (ej. el salario de diciembre cobrado el 11/12 pero para el ciclo que
arranca el 27/12) entra a `fund_movements` fechado en SU fecha, y hasta
entonces cuenta como **bloqueado**, no disponible (`saldoConReservas` en
`src/lib/fund.ts`). A pedido del usuario, los saldos que se muestran
(Fondo, Dashboard, Telegram, Previsiones) son el **total**, con lo bloqueado
y el disponible avisados aparte (`SaldoReservado`); Previsiones arranca del
total y no vuelve a sumar lo bloqueado cuando se libera. Registrar saldo
real también compara contra el total. Ver la receta en el README.

### Funciones compartidas entre página y cron: el cliente de Supabase se recibe por parámetro

Dos veces en este repo una función de `src/lib/` se armó llamando adentro a
`createSupabaseServerClient()` (atado a las cookies del request) y después
se la usó también desde `/api/cron/notificar-vencimientos`, que no tiene
sesión de usuario: el cliente quedaba sin autenticar, RLS le devolvía todo
vacío, y el resultado salía vacío/en cero sin ningún error visible — pasó
primero con el aviso diario y después, sin aprender la lección, con el
extracto mensual. `construirAvisoDiario` (`avisos.ts`) y
`construirExtractoMensual` (`extractoMensual.ts`) ya lo resuelven
recibiendo `supabase: any` como primer parámetro — el llamador decide si
pasa el cliente de sesión o el de service role. Cualquier función nueva
que se vaya a invocar tanto desde una página/Server Action como desde el
cron tiene que seguir ese mismo patrón: nunca crear el cliente adentro.

### Generación de movimientos y omisiones

`/mes-actual` genera los movimientos del período vigente a partir de las
plantillas activas en cada visita, pero es idempotente y barato: primero
chequea `period_generations` y si el período ya está marcado, no hace nada
más. Si el usuario borra a mano un movimiento generado desde plantilla, se
anota en `entry_omisiones` para que no reaparezca en el próximo render.

Editar una plantilla no toca los movimientos ya generados, **salvo una
excepción deliberada**: `monto`/`activo` tienen vigencias y quedan
congelados en la entry a la fecha en que se generó (ver
`src/lib/vigencias.ts`), pero `payment_method_id`/`category_id` son solo
clasificación, así que `updateExpenseTemplate` los propaga de inmediato a
**todos** los `expense_entries` con ese `template_id`, sin importar su
estado ni el período. Si agregás un campo nuevo a una plantilla, definir a
propósito si se comporta como el monto (vigencia, congelado) o como el
método/categoría (propagación inmediata) — no asumir ninguno de los dos por
default.

Las cuotas de préstamo (`cuotas_total`, `cuotas_pagadas_inicial`, ver
`src/lib/cuotas.ts`) son un caso mixto deliberado: `cuotas_total` se lee en
vivo de la plantilla, pero `numero_cuota` queda congelado en cada gasto al
generarse, y solo se renumera cuando se edita la configuración de cuotas de
esa plantilla. Una cuota cuenta como pagada al llegar a rescatado o pagado,
igual que la regla del fondo.

### Server vs. Client Components

Patrón dominante: página `async` (Server Component) que hace las consultas a
Supabase y pasa los datos + las Server Actions como props a un componente
`'use client'` que maneja filtros en vivo, edición inline y estados
optimistas (ver `useFilasOptimistas.ts`, `GastosEntriesTable.tsx`,
`GastosTemplateTable.tsx`). Los filtros de texto se resuelven en cliente sin
recargar; los filtros de estado/rango de fecha se resuelven vía
`searchParams` (recargan la página).

### Edición inline: compacta en móvil, siempre visible en escritorio

Patrón compartido por `GastosEntriesTable`, `IngresosEntriesTable` y
`ExtrasList`: en escritorio, la fila pendiente/editable muestra su
formulario (día o fecha + monto) siempre visible en su propia celda de la
tabla. En Extras, el nombre y el método también se editan, pero en la celda
del nombre (campos con aspecto de texto) y se envían con el Guardar de la
fila vía el atributo `form=`. El nombre es un `<textarea>` que crece
(`NombreEditable`), no un `<input>`: un input de una línea cortaba los
nombres largos que, como texto, pasaban a un segundo renglón. En la tarjeta móvil ese mismo formulario queda
oculto por defecto (mostrar 3-4 campos apilados por tarjeta se ve muy
cargado): un estado local `editandoMovil` por componente, y un botón
"Editar"/"Cerrar" en las acciones (solo cuando `compacto`), alternan entre
la vista compacta (nombre, fecha/día, método, monto, estado) y el
formulario. Al guardar se vuelve a la vista compacta. Nuevas grillas
editables en móvil deberían seguir este mismo patrón en vez de mostrar el
formulario siempre.

En escritorio, esas tablas tienen que entrar en un renglón por fila con el
sidebar abierto (contenido de ~1000px): método de pago y número de cuota van
como segunda línea debajo del nombre (no como columnas propias), etiquetas y
botones llevan `whitespace-nowrap`/`flex-nowrap`, y "Eliminar" es un ícono
(`IconPapelera`) — en la ficha móvil sigue siendo texto.

### Fechas: siempre `FechaInput`, nunca `<input type="date">`

El selector nativo muestra el formato del idioma del navegador (mm/dd/aaaa
en un Chrome en inglés) y no hay atributo que lo cambie.
`src/components/FechaInput.tsx` se lee siempre dd/mm/aaaa, envía el ISO en
un campo oculto con el `name` real (mismo patrón que `MontoInput`) y
conserva el calendario nativo detrás de un botón. Para mostrar una fecha
como texto, `formatFechaDMA` de `src/lib/period.ts`.

### useFilasOptimistas: pasar la lista tal cual llega por props

El hook suelta sus parches optimistas cada vez que la lista que recibe
cambia de **referencia**, no de contenido (ver el `useEffect` en
`useFilasOptimistas.ts`). Si un componente arma esa lista con un literal
nuevo en cada render en vez de pasar la prop tal cual (por ejemplo
`[...a, ...b]` o `grupos.flatMap(...)` calculado en el cuerpo de la
función), cualquier re-render local — incluido el que dispara el propio
clic en un botón — invalida el parche recién aplicado antes de que
lleguen los datos frescos del servidor, y la fila no desaparece (o
desaparece y vuelve a aparecer según qué gane la carrera). Si hace falta
derivar la lista a partir de las props en vez de pasarlas directo,
memoizarla con `useMemo` sobre esas props (ver `PanelRescateHoy.tsx` y
`RescatadoPorMetodo.tsx`).

El hook además espera cada acción: mientras no terminó, el parche de esa fila
sobrevive a cualquier dato nuevo que llegue (puede ser uno leído antes de
guardar); al terminar, bien o mal, hace `router.refresh()`, y si falló avisa
con un `alert`. Antes la promesa se ignoraba: cuando el servidor guardaba pero
la respuesta no llegaba al navegador (pasó en /salario, en medio de una ráfaga
de renovaciones de sesión), la fila volvía al dato viejo a los 10 segundos sin
ningún aviso, aunque la base estuviera bien. Por lo mismo, las acciones nuevas
no deberían ignorar el `error` de Supabase: que fallen, para que se vea.

### Previsiones: pendientes de cualquier período, no solo el vigente

`/previsiones` calcula el saldo al cierre del período vigente restando los
gastos pendientes y sumando los ingresos pendientes. Esas consultas filtran
`periodo <= periodoActual`, no `periodo = periodoActual`: un gasto que
quedó pendiente de un período que ya cerró (nunca se rescató ni se pagó,
así que nunca impactó `fund_movements`) igual va a salir del fondo en
algún momento y tiene que descontar la proyección.

### Favicon

`src/app/icon.tsx` y `apple-icon.tsx` generan el ícono en runtime con
`ImageResponse` de `next/og`, reutilizando el signo ₲ de la marca (el
mismo del login) sobre el verde pino de la paleta. La fuente (IBM Plex
Mono 600) se empaqueta local en `src/app/fonts/` en vez de dejar que Next
la resuelva sola: el fallback dinámico de satori para ese glifo específico
pega a Google Fonts en build y a veces devuelve 400, dejando el ícono en
blanco — mismo motivo por el que `layout.tsx` no usa `next/font` para el
resto de la app. El matcher de `middleware.ts` excluye `/icon` y
`/apple-icon`: sin eso, un visitante sin sesión (como en `/login`, donde
más se nota) recibía un 307 a `/login` en vez del PNG.

### Dashboard: Rescatar y Pagar en secciones separadas, agrupadas por método de pago

"Para rescatar antes del mediodía" (lo que vence hoy + atrasados de meses
anteriores) solo tiene el botón Rescatar; "Rescatado del mes, por método de
pago" solo tiene Pagar — mezclar las dos acciones en una sola sección la
sobrecargaba, y cada una corresponde a un paso distinto del flujo
(`PanelRescateHoy.tsx`, `RescatadoPorMetodo.tsx`). Las dos agrupan por
método de pago con el mismo formato compacto/desplegable (un renglón por
método con el total, clic para ver el detalle). Excepción: "Para rescatar"
agrupa primero por **cuenta de rescate** (`rescue_accounts`, asignada a cada
método vía `payment_methods.rescue_account_id`, leída en vivo) y adentro por
método, porque el total de cada cuenta es lo que se pide en un rescate; un
método sin cuenta queda como su propio grupo. Nuevos paneles del
dashboard que junten varias fuentes de gastos deberían seguir este mismo
formato en vez de listar todo plano.

### Editar la categoría de un gasto ya confirmado: gesto deliberado

`/fondo` → Movimientos confirmados permite corregir la categoría de un
gasto ya pagado (ej. algo cargado con la categoría equivocada), pero
detrás de un botón "Editar" por fila — nunca un `<select>` visible de
entrada, a pedido explícito del usuario para que no sea fácil cambiarla
sin querer revisando la lista. Mes actual/Extras no exponen esta edición:
ahí un gasto pagado queda de solo lectura a propósito.

### Autenticación

`middleware.ts` protege todas las rutas salvo `/login` y `/api/*` (las de
`/api/*` manejan su propia auth). `getAuthUser` y `getCurrentAccountId`
(`src/lib/supabase/account.ts`) están envueltos en `cache()` de React para
memoizar por request — usarlos siempre en vez de llamar
`supabase.auth.getUser()` directo, para no repetir el viaje de red.

### Componentes UI reutilizables

`src/components/ui/` tiene las piezas genéricas (`Layout.tsx` con
`PageHeader`/`Section`/`Aviso`, `Money.tsx` para formato de montos,
`StatusPill.tsx`, `FiltrosPanel.tsx`, `SearchInput.tsx`, `Paginador.tsx`,
`FormularioAlta.tsx`, `NuevoPanel.tsx`). Preferir estos antes de crear
markup nuevo para casos ya cubiertos. La paleta de color tiene significado
semántico fijo en `tailwind.config.js`: `pine` (verde) = fondo/ingresos/
confirmado, `brick` (rojo) = egresos, `ochre` = estado intermedio/avisos.

### Aviso diario por Telegram: silencio si no hay nada que rescatar

`construirAvisoDiario` (`src/lib/avisos.ts`) devuelve `null` cuando no hay
ningún gasto **pendiente** que venza hoy ni atrasado — un vencimiento de hoy
ya rescatado no cuenta, porque no requiere acción. El cron
(`/api/cron/notificar-vencimientos`) no manda nada por Telegram en ese caso,
para que el aviso diario no se vuelva ruido que se termina ignorando. El
botón "Enviar aviso de prueba" (Configuración → Telegram) pasa
`{ forzar: true }` para saltarse ese corte y poder confirmar la
configuración del bot aunque no haya nada pendiente.

### Notificaciones push y créditos del banco

`/api/avisos/credito-banco` es el segundo endpoint server-to-server con
service role, además del cron: lo llama un Google Apps Script desde el
Gmail del titular, autenticado con una clave por cuenta cuyo hash vive en
`bank_notice_keys` (el hash resuelve el `account_id`; no pasa por RLS, así
que todo filtra por esa cuenta). El HTML del correo se interpreta en
`src/lib/creditoBanco.ts`, no en el script, para poder corregir el formato
con un deploy. `enviarPush` (`src/lib/push.ts`) recibe el cliente de
Supabase por parámetro, igual que los avisos de Telegram. En iPhone la push
solo funciona con la app agregada a la pantalla de inicio: por eso existen
`src/app/manifest.ts` (display standalone) y `public/sw.js`, ambos fuera
del matcher del middleware. El service worker no cachea nada a propósito.

`/api/cron/aviso-rescates` es un segundo cron (otro trabajo en cron-job.org,
14:00): manda por push lo rescatado en el día por cuenta de rescate
(`src/lib/avisoRescates.ts`), tomando los egresos de `fund_movements` por su
`created_at` en hora de Asunción, no por `fecha`. Sin rescates, no manda nada.

### Comentarios

El código comenta el *por qué*, no el *qué* — sobre todo decisiones de
negocio no obvias (ej. por qué el egreso se registra al rescatar y no al
pagar) y fixes de bugs concretos con su causa. Seguir ese estilo en vez de
comentarios descriptivos genéricos.

## Variables de entorno

Ver `.env.example`: credenciales de Supabase (`NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — esta última
solo se usa server-to-server, en el cron y en el aviso de créditos del
banco, nunca debe llegar al cliente),
`TELEGRAM_BOT_TOKEN`, `CRON_SECRET` (protege `/api/cron/*`) y las claves
VAPID de las notificaciones push (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` —secreta—, `VAPID_SUBJECT`).

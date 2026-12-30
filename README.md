# finanzas-py

Aplicación de gestión financiera familiar: ingresos, gastos, plantillas
mensuales, control del fondo mutuo y previsiones a 12 meses.

## Estado del proyecto

**Etapa 1 — completada:** infraestructura base.
- Next.js 14 + TypeScript + Tailwind
- Autenticación con Google vía Supabase, con soporte para vincular un
  segundo correo Gmail a la misma cuenta familiar (`linkIdentity`)
- Schema completo de base de datos con Row Level Security (`supabase/schema.sql`), en esquema dedicado `finanzas_py` para convivir con otras apps del mismo proyecto Supabase
- Configuración: métodos de pago, categorías, destinatarios de Telegram
- Endpoint de cron protegido por secreto, listo para recibir la llamada
  diaria de cron-job.org (lógica de negocio completa se agrega en Etapa 5)

**Etapa 2 — completada:** plantillas y aplicación mensual.
- `/plantillas`: alta, edición (día/monto/método/categoría) y activación de plantillas de gastos e ingresos mensuales
- `/mes-actual`: respeta el ciclo de facturación 27–26; botón para generar los movimientos del período vigente a partir de las plantillas activas (sin duplicar si ya existen)
- Edición de día/monto por movimiento del mes sin afectar la plantilla
- Estados de gasto: pendiente → rescatado → pagado (con reversa)
- Estados de ingreso: pendiente → confirmado (con reversa)
- Al marcar un gasto como "pagado" o un ingreso como "confirmado", se genera automáticamente el movimiento correspondiente en el libro mayor del fondo (`fund_movements`); si se revierte el estado, el movimiento se elimina para mantener el saldo consistente
- **Fix de autenticación**: se agregó `middleware.ts`, que obliga a iniciar sesión para cualquier página que no sea `/login`, y redirige al dashboard si ya estás logueado y entrás a `/login`. También se agregó el botón de "Cerrar sesión" (con el email de la cuenta activa) en el sidebar, y se separó el layout para que `/login` no muestre el menú lateral.
- **Fix de creación de cuenta**: la primera cuenta familiar y el vínculo de correos adicionales ahora se crean con funciones de base de datos `SECURITY DEFINER` (`create_account_for_user`, `link_email_to_my_account`) en vez de inserts directos, evitando un problema de RLS+RETURNING en la primera fila de un usuario nuevo.

**Etapa 3 — completada:** extras y control de saldo del fondo.
- `/extras`: alta de gastos e ingresos puntuales (con fecha de vencimiento/aplicación, no plantilla), mismos estados y misma lógica de libro mayor que los movimientos regulares
- `/fondo`: carga única de saldo inicial; registro del saldo real informado por el usuario con cálculo automático del interés generado (diferencia contra el saldo calculado por el sistema); historial de chequeos de saldo; libro mayor de los últimos movimientos del fondo
- Las acciones de edición/estado de movimientos (`updateExpenseEntry`, `cambiarEstadoGasto`, etc.) se centralizaron en `src/lib/actions/entries.ts`, compartidas entre `/mes-actual` y `/extras`
- Fix de alineación de columnas en la tabla de plantillas de gastos (se pasó de una tabla HTML con `colSpan` a un grid CSS por fila)
- **Fix de fondo**: el egreso del fondo ahora se registra en el momento del "rescate" (que es cuando la plata realmente sale del fondo mutuo), no al marcar "pagado" — antes solo se registraba al pagar, lo cual no reflejaba el saldo real del fondo. Una vez rescatado, el monto queda bloqueado para edición.

**Etapa 4 — completada:** dashboard, previsiones y extracto.
- `/` (Dashboard): saldo actual del fondo, gráfico de ingresos vs. egresos de los últimos 6 períodos, y tabla de próximos vencimientos del período vigente
- `/previsiones`: proyección de saldo a 12 períodos, asumiendo que las plantillas activas se repiten; arranca del saldo real ajustado por lo pendiente del período actual; alerta si el saldo proyectado se vuelve negativo, con la fila resaltada en rojo (igual que el Excel anterior); gráfico de evolución
- `/extracto`: descarga en CSV de los movimientos confirmados del fondo, filtrado por rango de fechas

**Nota de diseño**: a diferencia del Excel anterior, las plantillas de este sistema no tienen banderas mes a mes (como las columnas Ene–Dic para "Cuota Rafa"/"Cuota Benja" aplicando solo Feb–Nov). Por ahora todas las plantillas activas se proyectan como recurrentes en todos los períodos. Si hace falta ese nivel de detalle estacional, se puede agregar como mejora — avisame si lo querés para la próxima etapa.

**Ajustes post-Etapa 4:**
- **Menú simplificado**: Métodos de pago, Categorías y Telegram ahora viven bajo un solo ítem "Configuración" (`/configuracion`, con pestañas internas). El sidebar bajó de 10 a 8 ítems.
- **Auto-generación en Mes Actual**: al entrar a `/mes-actual`, si el período vigente todavía no tiene movimientos generados desde las plantillas, se crean solos (mismo mecanismo idempotente que el botón manual, que sigue disponible por si se agrega una plantilla nueva después).
- **Filtros y totales en Mes Actual y Extras**: ambas pantallas ahora tienen filtro por nombre, estado y rango de fechas/días, con el total filtrado mostrado arriba de cada tabla.
- **Movimientos del fondo por día en el Dashboard**: barras por día del período vigente (27→26), ingresos hacia arriba y egresos hacia abajo, leídas de `fund_movements` (un gasto cuenta el día en que se rescató, no el de su vencimiento). Debajo, los 3 días con más egresos y su peso en el total del período.
  - **También lo previsto**: gastos pendientes (los rescatados ya cuentan como ejecutados) e ingresos pendientes, en su fecha, en el tono claro de cada serie y apilados sobre lo ejecutado. Un atrasado sin resolver se dibuja en el día de hoy. Mismo criterio que Previsiones: pendientes de este período o anteriores. El ranking de días suma ejecutado + previsto.
- **Gráfico de categorías en el Dashboard**: torta con la distribución de gastos del período vigente por categoría.
- **Extracto renombrado a Movimientos** (`/movimientos`): vista unificada de TODOS los gastos e ingresos de la cuenta (regulares y extra), con filtros por nombre/tipo/origen/estado/fecha, totales, y descarga en **Excel** (antes era CSV) reflejando los mismos filtros aplicados.

**Ajustes adicionales:**
- **Movimientos ahora muestra solo confirmados**: gastos pagados e ingresos confirmados únicamente (antes mostraba todo, incluyendo pendientes). Se sacó el filtro de "Estado" de la pantalla porque ya no aporta (todo lo que aparece está confirmado por definición).
- **Previsiones ahora suma extras futuros**: si cargás un gasto o ingreso extra en `/extras` con una fecha futura, se va a sumar automáticamente al período que le corresponde en la proyección de 12 meses (se marca con una etiqueta "+ extra" en la tabla). Esto requirió corregir un bug: el campo `periodo` de un extra se calculaba con la fecha de HOY en vez de con la fecha de vencimiento/aplicación elegida, por lo que un extra futuro terminaba mal ubicado.
- **Eliminar en Mes Actual**: los gastos/ingresos generados desde plantillas ahora se pueden borrar individualmente (solo si están en estado "pendiente" — si ya está rescatado/pagado/confirmado hay que revertir primero). Borrar un movimiento del mes nunca toca la plantilla de origen, y editar/desactivar una plantilla nunca afecta movimientos ya generados o confirmados — son filas independientes por diseño, y la base de datos lo refuerza a nivel estructural.
- **Saldo inicial editable**: ahora se puede corregir el monto/fecha del saldo inicial del fondo después de cargado (antes era de una sola vez, sin vuelta atrás). Al editarlo, el movimiento correspondiente en el libro mayor (`fund_movements`) se actualiza junto con él, para que el saldo del fondo siga siendo consistente.
- **Orden en Mes Actual y Plantillas**: los gastos ahora se ordenan por día (respetando el ciclo 27→26, no el orden numérico 1-31), después por método de pago, y después por nombre. Los ingresos se ordenan por día y nombre (no tienen método de pago).
  - **Orden por columna en Configuración → Plantillas**: en escritorio, clic en una cabecera ordena la grilla por esa columna y otro clic invierte el sentido. "Día" sigue el ciclo 27→26, y los gastos sin método o categoría quedan siempre al final. Se ordena por lo guardado, no por lo que se está editando.
  - **Orden por columna en Métodos de pago y Categorías**: mismas cabeceras, también en móvil. Arrancan ordenadas por nombre (antes, por fecha de creación); "Estado" pone primero los activos y los métodos sin cuenta de rescate quedan al final al ordenar por cuenta.
- **Buscador en vivo en Plantillas**: las tablas de gastos e ingresos mensuales ahora filtran mientras se escribe, sin recargar la página (se extrajo la lógica a componentes cliente `GastosTemplateTable` e `IngresosTemplateTable`).
- **Menú reordenado**: Dashboard, Mes actual, Extras, Fondo mutuo, Movimientos, Plantillas, Previsiones, Configuración.

**Reorganización mayor (post-Etapa 4, ronda 2):**
- **Buscador en vivo en Mes Actual**: igual que en Plantillas, ahora las tablas de gastos e ingresos del período filtran por nombre al instante. Los filtros de estado y rango de día siguen siendo por botón (consultan la base directamente).
- **Pendientes de meses anteriores visibles en Mes Actual**: si arrancó un período nuevo y quedó algo sin resolver del anterior (por ejemplo, un gasto que nunca se rescató), ahora aparece en una sección aparte arriba de todo, con la misma posibilidad de editar/cambiar estado/eliminar — no hace falta ninguna pantalla adicional para encontrarlo.
- **Fondo mutuo y Movimientos se fusionaron**: `/movimientos` ya no existe como pantalla separada; todo su contenido (filtros, totales, descarga Excel) ahora vive dentro de `/fondo`, debajo del saldo actual y del registro de saldo del fondo. Además, la lista de movimientos ahora también incluye los intereses y el saldo inicial (antes esos solo se veían en la sección vieja de "últimos movimientos" del fondo, separados de gastos/ingresos).
- **Saldo inicial trasladado a Configuración**: la carga/edición del saldo inicial del fondo ahora es una pestaña más dentro de Configuración, no una sección de la pantalla de Fondo.
- **Plantillas trasladado a Configuración**: ya no es un ítem del menú principal — ahora es la primera pestaña dentro de Configuración (`/configuracion/plantillas`).
- **Menú final**: Dashboard, Mes actual, Extras, Fondo mutuo, Previsiones, Configuración (con pestañas: Plantillas, Métodos de pago, Categorías, Saldo inicial, Telegram).

**Etapa 5 — completada:** notificaciones diarias por Telegram.
- `src/lib/avisos.ts` arma el mensaje: gastos que vencen hoy, atrasados sin rescatar, total a rescatar antes del mediodía y saldo del fondo. Calcula la fecha real de cada gasto (los extras la tienen explícita; los regulares se derivan del período 27–26 y el día).
- `GET /api/cron/notificar-vencimientos` recorre las cuentas con destinatarios activos y envía. Autenticación por `Authorization: Bearer <CRON_SECRET>` o `?token=<CRON_SECRET>`.
- Si no hay vencimientos ni atrasados, **no manda nada**: un aviso diario que llega siempre se vuelve ruido que se ignora.
- Un destinatario que falle (por ejemplo, alguien que bloqueó el bot) no corta el envío a los demás; el resultado detallado vuelve en la respuesta del endpoint.
- Botón "Enviar aviso de prueba" en Configuración → Telegram, para verificar token y chat_id sin esperar al horario del cron.

**Alcance original completo.** Todos los requisitos funcionales del pedido inicial están implementados.

## Puesta en marcha

### 1. Supabase
> Este proyecto está pensado para **compartir un proyecto de Supabase existente**
> (por ejemplo `vacamanager` o `irp-py`) sin afectar esas apps: todas las
> tablas de finanzas-py viven en su propio esquema de Postgres, `finanzas_py`,
> separado de `public`. También podés usar un proyecto nuevo si preferís;
> el esquema dedicado funciona igual en ambos casos.

1. Elegí el proyecto de Supabase a usar (existente o nuevo).
2. En el SQL Editor, ejecutar el contenido de `supabase/schema.sql`. Esto crea el esquema `finanzas_py` y todas las tablas ahí adentro — no toca nada de `public` ni de otros esquemas.
3. **Paso obligatorio y fácil de olvidar**: ir a Project Settings > API > "Exposed schemas" y agregar `finanzas_py` a la lista (sin sacar `public`, que puede estar en uso por las otras apps). Sin este paso, el cliente de Supabase no puede leer ni escribir estas tablas.
4. En Authentication > Providers, habilitar Google y cargar el Client ID / Secret de Google Cloud (si ya está habilitado por otra app del mismo proyecto, no hay que volver a configurarlo).
5. En Authentication > URL Configuration, agregar como Redirect URL:
   `https://<tu-dominio>.vercel.app/api/auth/callback` (agregarla a la lista existente, no reemplaza las de las otras apps).

> **Nota sobre reutilizar el proyecto:** la tabla `auth.users` de Supabase es
> compartida por todas las apps del mismo proyecto (es la única parte no
> aislada por esquema). Esto no genera conflicto: si te logueás con el mismo
> Gmail que usás en vacamanager o irp-py, simplemente ya existe ese usuario
> en `auth.users`, y finanzas-py de todos modos solo ve y escribe filas de
> `finanzas_py.account_users` — sus propios datos, sin mezclarse con las
> otras apps.

### 2. Variables de entorno
Copiar `.env.example` a `.env.local` y completar con los valores de tu proyecto de Supabase y tu bot de Telegram.

### 3. Instalación local
```bash
npm install
npm run dev
```

### 4. Deploy en Vercel
1. Subir este repositorio a GitHub.
2. Importar el repo en Vercel.
3. Cargar las mismas variables de entorno del `.env.local` en la configuración del proyecto en Vercel.
4. Deploy.

### 5. Cron job (cron-job.org)
1. Crear una tarea nueva apuntando a:
   `https://<tu-dominio>.vercel.app/api/cron/notificar-vencimientos`
2. Agregar el header `Authorization: Bearer <CRON_SECRET>` (el mismo valor que pusiste en la variable de entorno `CRON_SECRET`).
3. Programar el horario deseado (ej. todos los días a las 8:00).

### 6. Vincular un segundo correo Gmail a la misma cuenta
Una vez logueado con el primer correo, desde Configuración (se habilita en Etapa 2) se puede invocar `linkIdentity` para sumar el segundo Gmail a la misma cuenta familiar, sin crear una cuenta separada.

---

## Optimizaciones de performance (agosto 2026)

### PASO OBLIGATORIO antes de desplegar esta versión

Ejecutar en el SQL Editor de Supabase:

```
supabase/optimizaciones_performance.sql
```

Crea dos tablas nuevas (`entry_omisiones`, `period_generations`) y varios
índices. Es idempotente. Sin este script la app sigue funcionando, pero el
borrado de movimientos regulares vuelve a fallar (reaparecen) y no hay ganancia
de velocidad en `/mes-actual`.

### Qué se corrigió

**Bug de eliminación.** `/mes-actual` regenera los movimientos desde las
plantillas en cada render. Al borrar un gasto regular, el render inmediatamente
posterior lo volvía a crear: parecía que el botón "Eliminar" no hacía nada.
Ahora, al borrar un movimiento que vino de una plantilla, se anota la omisión en
`entry_omisiones` y esa plantilla ya no se regenera para ese período. Si el
borrado fue sin querer, aparece un botón "Restaurar movimientos eliminados" al
pie de la página.

**Lentitud al cambiar de estado.** Tres frentes:

1. *Feedback inmediato*: los botones Rescatar / Pagar / Revertir / Eliminar
   ahora actualizan la fila en el acto y muestran "Guardando…", en vez de dejar
   la pantalla congelada hasta que vuelve la respuesta del servidor.
2. *Menos viajes a la base*: un cambio de estado pasó de 4 consultas
   secuenciales a 2 (el UPDATE devuelve la fila con `.select()` y la búsqueda
   del movimiento del fondo va en paralelo).
3. *Menos trabajo por render*: la generación mensual se saltea entera si el
   período ya está marcado como generado — de 6 consultas a 1 liviana en cada
   visita a `/mes-actual`. La autenticación se memoiza por request en vez de
   consultarse 2-3 veces.

---

## Método/categoría de plantillas ahora se propagan a los gastos generados

### PASO OBLIGATORIO antes de desplegar esta versión

Ejecutar en el SQL Editor de Supabase:

```
supabase/sincronizar_metodo_categoria_gastos.sql
```

Sincroniza, de una sola vez, el método de pago y la categoría de todos los
gastos ya generados con los de su plantilla actual. Es idempotente. Sin este
script, los gastos generados antes de este cambio van a seguir mostrando el
método/categoría viejo hasta que se edite la plantilla de nuevo.

### Qué se corrigió

A diferencia del monto (que tiene vigencias y queda "congelado" en la fecha
de cada movimiento), método de pago y categoría son solo datos de
clasificación. Antes, cambiar cualquiera de los dos en una plantilla
(`Configuración → Plantillas`) no se reflejaba en los gastos ya generados
desde ella — ni los históricos ni los del mes actual, que seguían mostrando
el valor con el que se habían generado. Ahora, al editar una plantilla, el
cambio se propaga automáticamente a todos los gastos generados desde ella,
sin importar su estado.

---

## Descuentos de salario (`/salario`)

### PASO OBLIGATORIO antes de desplegar esta versión

Ejecutar en el SQL Editor de Supabase:

```
supabase/descuentos_salario.sql
```

Crea tres tablas nuevas en `finanzas_py` (`salary_sources`,
`salary_deductions`, `salary_deduction_payments`) con RLS y el patrón de
`auth_account_ids()`. Es idempotente. Sin este script la pantalla `/salario`
aparece vacía y no permite guardar nada, pero el resto de la app (y el
aviso diario) sigue funcionando igual.

### Qué es

Registro y recordatorio de lo que se paga con el salario **antes** de
transferir al fondo mutuo: cuotas de préstamos, otros descuentos y la propia
transferencia al fondo. **Es un módulo aparte**: no escribe ni lee
`fund_movements`, `income_entries` ni `expense_entries`, así que no cambia el
saldo del fondo, las previsiones, el extracto mensual ni los rescates.

### Reglas

- **Fuentes de salario**: nombre, titular (solo etiqueta: los dos usuarios de
  la cuenta ven y editan todo), día de cobro, monto bruto, activo, orden.
- **Conceptos** por salario: tipo `prestamo`, `transferencia_fondo` u `otro`,
  monto de la cuota y, para préstamos, cuotas totales (opcional) y cuotas ya
  pagadas antes de empezar a usar el módulo.
- **Período**: ciclo 27→26 de `src/lib/period.ts`. La fecha del recordatorio
  es el día de cobro de la fuente dentro de ese período.
- **Pendiente** = concepto activo (y salario activo), sin registro en el
  período y, si es préstamo con cuotas totales, con cuotas restantes > 0. Se
  calcula al vuelo (`src/lib/salario.ts`): no se generan filas por adelantado
  ni se usa `period_generations`/`entry_omisiones`. Solo cuenta el período
  vigente: un concepto que no se registró en un período ya cerrado no se
  arrastra al siguiente.
- **Cuotas restantes** = cuotas totales − cuotas ya pagadas antes − suma de
  `cuotas_cubiertas` de los registros `pagado`. El fin estimado es la fecha de
  cobro del período en que cae la última cuota.
- **Marcar pagado**: precarga cuota × cuotas cubiertas, editable. Se pueden
  cubrir varias cuotas a la vez (adelanto): acorta el préstamo, pero el mes
  siguiente el concepto vuelve a figurar como pendiente.
- **Omitir este mes**: registro `omitido`, deja de figurar como pendiente.
- **Revertir**: borra el registro del período y vuelve a pendiente.
- Un solo registro por concepto y período (`unique (salary_deduction_id, periodo)`):
  el adelanto va en ese mismo registro con `cuotas_cubiertas > 1`.
- **Saldo pendiente** = bruto − lo ya debitado − lo que falta debitar en el
  período (cuota de cada concepto pendiente; lo omitido, inactivo o
  terminado no resta) − lo ya transferido al fondo. Antes de transferir es
  el sugerido para la transferencia (editable); una vez transferido baja
  a 0.
- **Transferencia al fondo**: se precarga con el saldo pendiente. Es informativa: **no**
  crea ningún movimiento en el fondo; el ingreso al fondo se sigue cargando
  como hasta ahora (plantilla de ingreso o extra).

### Dónde aparece

- `/salario` (menú "Salario"): una tarjeta por salario con bruto, descuentos
  del período y su estado, cuotas restantes y fin estimado, y lo transferido
  al fondo. En escritorio el formulario de pago de un pendiente está siempre
  visible; en móvil va detrás de "Editar"/"Cerrar".
- Dashboard: panel "Pendientes del salario", solo si hay pendientes, agrupado
  por salario (mismo formato desplegable que "Para rescatar antes del
  mediodía"). El botón "Pagado" registra con el monto precargado y 1 cuota.
- Aviso diario de Telegram: sección "Pendientes del salario" con los
  pendientes cuya fecha de cobro del período ya llegó. El aviso sigue sin
  mandarse solo si no hay nada ni para rescatar ni del salario.

---

## Préstamos en cuotas en las plantillas de gastos

### PASO OBLIGATORIO antes de desplegar esta versión

Ejecutar en el SQL Editor de Supabase:

```
supabase/cuotas_plantillas.sql
```

Agrega `cuotas_total` y `cuotas_pagadas_inicial` a `expense_templates`, y
`numero_cuota` a `expense_entries`. Es idempotente. **Sin este script, Mes
actual, Configuración → Plantillas y Previsiones fallan**, porque ya leen
esas columnas.

### Qué hace

Mismo concepto que los préstamos de `/salario`, aplicado a los gastos de la
plantilla mensual (`src/lib/cuotas.ts`):

- En Configuración → Plantillas, cada gasto tiene un botón "Cuotas" para
  cargar las cuotas totales y cuántas lleva pagadas **en total** hasta hoy.
  Las que ya figuran rescatadas/pagadas en la app se descuentan solas; en la
  base se guarda solo la diferencia (`cuotas_pagadas_inicial`). Dejar
  "Cuotas totales" vacío lo vuelve un gasto sin fin, como antes.
- La plantilla muestra "quedan N de T cuotas · fin estimado dd/mm/aaaa".
- **Cuota pagada** = el gasto llegó a rescatado o pagado (lo primero que
  pase), igual que la regla del fondo. Revertir a pendiente la vuelve a
  sumar a las restantes.
- Cada gasto generado guarda su número de cuota (`numero_cuota`) y Mes actual
  muestra "cuota 13 de 60". Se congela al generar, como el monto; si se
  cambia la configuración de cuotas de la plantilla, se renumeran los gastos
  ya generados de esa plantilla.
- Al llegar a la última cuota, la plantilla **deja de generar gastos sola**,
  sin tener que desactivarla.
- **Previsiones** proyecta el préstamo solo por las cuotas que quedan.
- Un gasto de préstamo borrado a mano en un mes (omisión) no cuenta como
  cuota: el préstamo se corre un mes.
- Sin adelantos de cuotas por ahora: si alguna vez se adelanta, se corrige
  subiendo "Ya pagadas".

---

## Fondo mutuo: secciones plegables y "Variación" en vez de "Neto"

- "Registrar saldo real" y "Extracto mensual" quedan plegados por defecto
  (`SeccionPlegable`): se usan de vez en cuando. Plegado, el primero igual
  muestra el último registro (fecha y saldo).
- Movimientos confirmados ya no muestra "Neto" (ingresos − egresos): dejaba
  afuera intereses y saldo inicial, así que nunca coincidía con el saldo del
  fondo. Ahora muestra **Variación** = ingresos + intereses − egresos, el
  **Saldo inicial** cuando entra en la lista y, sin filtros, **Rescatado sin
  pagar** (gastos rescatados que todavía no se marcaron pagados: la plata ya
  salió del fondo pero no figuran en la lista de confirmados). Sin filtros,
  si la cuenta cierra, se muestra: saldo inicial + variación − rescatado sin
  pagar = saldo actual.
- Las fechas de la pantalla se muestran dd/mm/aaaa.

---

## Aviso de gastos que caen en fin de semana

Los días fijos de las plantillas caen en sábado o domingo según el mes, y
esos días no se pueden hacer los rescates del fondo. Por ahora es solo
aviso: la fecha se corrige a mano.

- **Mes actual y Extras**: un gasto **pendiente** cuya fecha cae en fin de
  semana muestra "· cae sábado" / "· cae domingo" en ocre, en la línea gris
  debajo del nombre (escritorio y móvil). Lo ya rescatado o pagado no se
  marca.
- **Telegram, día 27** (primer día del ciclo, junto con el extracto): un
  mensaje aparte con los gastos del ciclo que arranca que caen en fin de
  semana. Como ese día los gastos regulares pueden no estar generados
  todavía, se arma desde las plantillas vigentes con las mismas reglas que
  la generación (vigencias, omisiones, préstamos en cuotas terminados); si
  el gasto ya existe, usa su día real. Suma los extras pendientes del
  período. Si no hay ninguno, no se manda nada.

---

## Ingreso cobrado antes de tiempo: bloqueado hasta su fecha (ej. salario de diciembre)

Caso típico, todos los años: el salario de diciembre se cobra antes (ej.
11/12, junto con el aguinaldo), pero es para los gastos del ciclo que
arranca el 27/12. Tiene que estar en el fondo sin aparecer como plata
disponible para diciembre.

### Cómo cargarlo (receta)

1. **Extras → Nuevo ingreso extra**: nombre (ej. "Salario diciembre"), monto,
   **fecha = 27/12** (el día en que se aplica, no el del cobro) y en
   **Reemplaza a** elegir la plantilla del salario ("Salario Abel").
2. **Confirmarlo** el día que la plata entra al fondo (ej. 11/12). Como su
   fecha es futura, el movimiento del fondo queda fechado el 27/12 y hasta
   entonces se ve como **bloqueado**. La fecha es la del ciclo en que se
   usa, **no la del cobro**: con fecha 11/12 el «Reemplaza a» no tiene
   efecto (el salario de ese ciclo ya estaba confirmado) y el ingreso se
   cuenta dos veces; el alta lo avisa.
3. El aguinaldo, como siempre: ingreso extra con su fecha.
4. Descuentos de salario (préstamos, etc.) debitados el 11/12: aparecen
   pendientes recién el 27/12 (ciclo de enero); marcarlos pagados ese día
   con fecha de pago **11/12**.

### Qué hace la app

- **Reemplaza a**: anota una omisión de esa plantilla en ese ciclo, así la
  generación del 27/12 no crea el salario regular (no se duplica). Si ya
  estaba generado y pendiente, lo borra.
- **Saldo**: Fondo, Dashboard y el aviso de Telegram muestran el saldo
  **total** (la plata ya está en el fondo) y debajo «🔒 ₲X bloqueado hasta
  el 27/12 · Disponible para usar ₲Y». Ese día deja de estar bloqueado.
- **Registrar saldo real** compara contra el **total** (disponible +
  bloqueado), porque la plata ya está en la cuenta: no se anota un interés
  falso.
- **Previsiones** arranca del total (incluye lo bloqueado) y no lo vuelve a
  sumar cuando se libera: el período actual muestra cuánto sigue bloqueado
  al cierre y lo disponible (y avisa si lo disponible queda negativo), y el
  ciclo en que se libera lo indica. Además ya no proyecta las plantillas
  omitidas/reemplazadas en ciclos futuros.
- **Fix**: confirmar o revertir un ingreso extra ya no le pisa/borra su fecha.

## Notificaciones push: aviso de cada crédito del banco

Avisa en el celular de cada usuario de la cuenta, en el momento en que
Banco GNB acredita un depósito (ej. el rescate del fondo mutuo). El banco
no expone sus propias push, pero sí manda un correo por cada crédito
(remitente `noreply@bancognb.com.py`, asunto «Transferencia SPI»): un
Google Apps Script en el Gmail del titular lo lee cada minuto y se lo pasa
a la app, que manda la notificación. No toca el fondo ni ningún saldo: es
solo un aviso.

### PASOS OBLIGATORIOS antes de desplegar esta versión

1. Ejecutar en el SQL Editor de Supabase:

   ```
   supabase/notificaciones_push.sql
   ```

   Crea `push_subscriptions`, `bank_notice_keys` y `bank_credit_notices`
   en `finanzas_py`, con RLS. Es idempotente.

2. Variables de entorno en Vercel (Production y Preview):
   `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`.
   No hace falta generarlas a mano: **Configuración → Notificaciones** las
   muestra listas mientras falten. Cargarlas una sola vez y redeployar;
   cambiarlas después invalida todos los dispositivos ya activados.

### Puesta en marcha

1. **Cada persona, en su iPhone** (iOS 16.4+): Safari → Compartir →
   «Agregar a inicio». Abrir la app **desde ese ícono**, iniciar sesión
   con su Gmail, ir a Configuración → Notificaciones → **Activar
   notificaciones** y aceptar el permiso. «Enviar prueba» confirma que
   llega. Apple no permite push en Safari suelto, solo en la app agregada
   a la pantalla de inicio.
2. **Una sola vez, el titular de los correos del banco**: en la misma
   pantalla, **Generar el script** (desde producción, para que apunte a
   ella), pegarlo en `script.google.com` → Nuevo proyecto, guardar y
   ejecutar la función `instalar` (pide permiso para leer el Gmail).

### Cómo funciona

- El script guarda la hora del último correo procesado y cada minuto
  manda a `/api/avisos/credito-banco` el HTML de los correos nuevos del
  banco. Si la app no responde, no avanza y lo reintenta al minuto
  siguiente.
- La app lo autentica con la clave del script (en la base queda solo el
  hash, y regenerarla invalida la anterior), descarta lo que no es un
  crédito recibido, extrae comprobante, importe, fecha, quién envió y desde
  qué banco (`src/lib/creditoBanco.ts`) y avisa a todos los dispositivos de
  la cuenta. El comprobante se anota en `bank_credit_notices`, así un
  reintento no avisa dos veces.
- El formato del correo se interpreta en el servidor, no en el script: si
  el banco lo cambia, se corrige con un deploy sin tocar la cuenta de
  Google.
- Los dispositivos que desactivan el permiso o borran el ícono se limpian
  solos en el siguiente envío.

## Notificación push: rescates del día (14:00)

Los días en que se marcó algún gasto como rescatado, a las 14:00 llega una
push con el total rescatado y el detalle sumado por cuenta de rescate (la
cuenta a la que se transfirió), para cotejarlo contra los avisos de crédito
del banco. Los días sin rescates no llega nada.

### PASO OBLIGATORIO al desplegar esta versión

En cron-job.org, crear un trabajo **nuevo** (además del de la mañana):

- URL: `https://<tu-dominio>.vercel.app/api/cron/aviso-rescates`
- Horario: 14:00, zona horaria `America/Asuncion`
- Auth: header `Authorization: Bearer <CRON_SECRET>` (o `?token=<CRON_SECRET>`)

No requiere SQL ni variables nuevas: usa las tablas y claves VAPID de las
notificaciones push.

### Reglas

- Cuenta los egresos del fondo de gastos **marcados hoy** (hora de
  Asunción), sea a rescatado o directo a pagado: es cuando la plata sale
  del fondo. No usa la fecha elegida del movimiento, así que algo cargado
  hoy con fecha atrasada también entra. Si se revirtió a pendiente, no.
- La cuenta se lee en vivo del método de pago, como en el dashboard; un
  método sin cuenta asignada aparece como su propio renglón.
- Llamar a la URL a mano en cualquier momento manda lo rescatado hasta
  ese momento (sirve para probar). Si se llama dos veces el mismo día, la
  segunda push reemplaza a la primera en el celular.

## Cuentas de rescate: a qué cuenta pedir cada rescate del fondo

El administrador del fondo mutuo deja elegir a qué cuenta bancaria se
transfiere cada rescate. Cada método de pago apunta a la cuenta desde la
que después se paga, y el dashboard suma por cuenta cuánto hay que rescatar.

### PASO OBLIGATORIO antes de desplegar esta versión

Ejecutar en el SQL Editor de Supabase:

```
supabase/cuentas_rescate.sql
```

Crea `rescue_accounts` (con RLS) y agrega `payment_methods.rescue_account_id`.
Es idempotente.

### Reglas

- **Configuración → Métodos de pago**: abajo se cargan las cuentas de
  rescate (nombre, banco, nº de cuenta, titular); en cada método, un
  selector elige su cuenta y se guarda al cambiarlo. Varios métodos pueden
  compartir cuenta.
- **Dashboard → "Para rescatar antes del mediodía"** agrupa por cuenta de
  rescate: el total de cada cuenta es lo que se pide en ese rescate. Al
  desplegarla muestra el subtotal de cada método y sus gastos, con el botón
  Rescatar como antes. "Copiar nº" copia el número de cuenta.
- **Rescatar todo** (solo en los grupos con cuenta): pide confirmación con
  la cantidad y el total, y marca como rescatados todos los gastos de esa
  cuenta, uno por uno con la misma acción de siempre (cada uno crea su
  egreso en el fondo).
- Un método **sin cuenta asignada** queda como su propio grupo (como antes
  de existir las cuentas), marcado «sin cuenta de rescate», al final.
- La cuenta se lee **en vivo** desde el método: cambiarla reagrupa todo lo
  pendiente, igual que método/categoría. No se guarda en el gasto a qué
  cuenta fue cada rescate.
- "Rescatado del mes" sigue agrupado por método de pago: el pago se hace
  por método.
- **Aviso diario de Telegram**: suma un bloque «💸 Rescate por cuenta» con
  el mismo agrupamiento (pendientes de hoy + atrasados): total por cuenta,
  banco, nº (tocarlo lo copia) y métodos; los métodos sin cuenta van al
  final. Si ningún método tiene cuenta asignada, el bloque no aparece.

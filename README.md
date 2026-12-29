# MAGENTA: Backend

API de **Magenta** (*Maintenance General Tasks*), la herramienta de trabajo del técnico de mantenimiento en el ecosistema CycloNet.
NestJS + Prisma + PostgreSQL. Puerto `4300`. Rutas bajo `/api`.

- Producto, decisiones y modelo de comisión: [`docs/PROPUESTA.md`](docs/PROPUESTA.md).
- **Authoriza:** emite los JWT (rol `tecnicoMagenta`) y factura la comisión de Magenta.
- **Shotra:** canal de trabajos. Un contrato firmado allá crea una OT aquí.
- **FactoNet:** el técnico paga ahí las facturas de Authoriza.

## Puesta en marcha (local)

```bash
cp .env.example .env    # llenar DATABASE_URL y AUTHORIZA_JWT_SECRET
npm install
npx prisma migrate dev  # aplica las migraciones y genera el cliente
npx prisma db seed      # tipos de equipo globales + regla de comisión
npm run dev             # http://localhost:4300/api/health · Swagger en /docs
```

Como Shotra, se trabaja contra la base de staging en RDS por un túnel SSH (ver `Shotra/Backend_Shotra/README.md` para el comando); la base es `magenta_staging`.

## Comandos

```bash
npm run build
npm test                                   # jest (unitarios)
npx jest src/commissions/commission-calc.spec.ts   # un solo archivo
npm run prisma:studio
```

## API

Todas las rutas piden un JWT de Authoriza con rol `tecnicoMagenta` (o `adminMagenta`), salvo `GET /api/health`. Cada técnico ve solo lo suyo; un id ajeno responde 404. Swagger con los cuerpos completos en `/docs` (fuera de producción).

| Ruta | Qué hace |
|---|---|
| `GET` / `PATCH /api/technicians/me` | Perfil del técnico. La primera llamada lo crea a partir del token (el registro lo hace Authoriza). |
| `POST /api/work-orders/:id/evidence/:evidenceId/shotra-portfolio` | Lleva una foto de la OT **terminada** al portafolio del técnico en Shotra (`POST {SHOTRA_API_URL}/api/internal/portfolio`): la misma imagen de Cloudinary, con el título de la OT y el equipo, sin datos del cliente. Marca `shotraPortfolioAt`; repetir no la duplica. Sin perfil de Shotra o con 10 fotos, 409 con el motivo. |
| `GET /api/internal/equipment-types` | **Interno** (`x-internal-key`): tipos de equipo globales (`key`, `name`, `icon`; "Otro" al final). Shotra los ofrece al publicar un mantenimiento. |
| `GET /api/internal/kotiza/accounts/:authorizaUserId` | **Interno** (`x-internal-key`): dice si esa cuenta usa Magenta. Kotiza lo pregunta antes de ofrecer la conexión. |
| `PUT /api/internal/kotiza/appointments/:id` | **Interno** (`x-internal-key`): cómo está una cita de Kotiza. `CONFIRMED` crea la OT (`source=DIRECT`, una por `kotizaCitaId`) o la mueve; `PENDING` la deja sin fecha; `CANCELLED` la cancela. Una OT terminada no cambia. Se puede repetir sin duplicar. De vuelta, mover, cancelar o terminar aquí esa OT se le cuenta a Kotiza (`PUT {KOTIZA_API_URL}/api/internal/magenta/citas/:id`); si no responde queda `kotizaPending` y se reintenta cada 5 min. |
| `GET /api/internal/kotiza/accounts/:authorizaUserId/busy?from&to` | **Interno** (`x-internal-key`): horas con órdenes abiertas de la cuenta (propias y asignadas por una empresa), para que Kotiza no las ofrezca. Sin duración cuentan una hora. |
| `POST /api/internal/shotra/contracts` | **Interno** (`x-internal-key`, lo llama Shotra al firmarse un contrato). Si el ofertante usa Magenta, crea (una vez por contrato) la OT `source=SHOTRA` con el precio acordado y el solicitante como cliente (`shotraRequesterId`). Si la solicitud trae el equipo (`request.equipment`: `typeKey`, marca, modelo, ubicación), se crea en el cliente con la plantilla de su tipo (o se reutiliza uno igual) y la OT queda ligada a él; un tipo desconocido queda como "Otro". Al cerrar esa OT, el valor cobrado es el acordado y Magenta avisa a Shotra (`POST {SHOTRA_API_URL}/api/internal/contracts/:id/delivered`, con el enlace del informe); si falla, reintenta cada 15 min. |
| `/api/equipment/:id/plan` | **Mantenimiento recurrente** del equipo (uno por equipo): `GET`, `PUT` (cada N semanas o meses, fecha y hora de la próxima visita, duración, días de anticipación, título, activo; empresa: `assignedTechnicianId`, el técnico fijo al que le nacen asignadas las OT, `null` lo quita) y `DELETE`. Unos días antes de cada fecha (7 por defecto) se crea sola la OT preventiva con el equipo, una por plan y fecha, y el plan avanza; un cron diario (6 a. m.) revisa todos. Si el equipo se archiva, el plan se apaga. Con el contrato de uso suspendido o cancelado en Authoriza no se crean OT y el plan espera; si Authoriza no responde, se crean igual. Al cerrar una OT con otra fecha de próximo mantenimiento, el plan se mueve a esa fecha. |
| `GET /api/online-payments`, `… /work-orders/:id/online-charge` | Cobro en línea con Mercado Pago, apagado sin sus variables: `docs/COBRO_EN_LINEA.md`. |
| `GET /api/indicators?months=6&technicianId=` | Con equipo de trabajo trae `team` (comparación por persona); `technicianId` filtra a una. Indicadores del técnico (hora de Colombia): por mes (terminadas, cobrado, costos, comisión, utilidad), a tiempo (terminadas el día programado o antes), mediana de horas de respuesta en reparaciones (de crear a iniciar), fallas repetidas (2+ reparaciones del mismo equipo en 90 días), clientes por utilidad, órdenes abiertas y vencidas, y calificación promedio. |
| `GET /api/maintenance-plans/visits?from&to` | Visitas futuras de los mantenimientos recurrentes activos en el rango (máx. 13 meses) que todavía no tienen OT: plan, fecha, duración, título, equipo, cliente y técnico fijo. Para mostrarlas en la agenda. |
| `/api/cost-presets` | Precios frecuentes del técnico (visita, repuestos, desplazamiento...): listar, crear (con `id` del teléfono), editar (`PATCH /:id`) y borrar (`DELETE /:id`, repetible). Hasta 100. Solo sugieren valores al agregar un costo a una OT; editarlos no cambia los costos ya registrados. |
| `/api/clients` | Listar (`q`, `includeArchived`), ver (con equipos y últimas OT), crear, editar, archivar (`DELETE`). `latitude`/`longitude` es el punto en el mapa: al cambiarlo pasa a sus OT abiertas en esa dirección; cambiar la dirección sin enviar el punto lo borra. |
| `/api/equipment-types` | Tipos globales más los propios. Crear y editar solo los propios. |
| `/api/equipment` | Listar (`clientId`, `typeId`, `status`, `q`, `dueBefore` para mantenimientos vencidos), hoja de vida (`GET :id`), crear, editar, archivar. Los `attributes` se validan contra los campos del tipo. |
| `/api/work-orders` | Listar (`status`, `clientId`, `equipmentId`; empresa: `assignee` = id del técnico, el propio o `none` = sin asignar; `overdue=true` = atrasadas; `from`/`to` = agenda), ver (con costos, comisión y `totals`), crear (código `MGT-<cuenta>-<consecutivo>`, p. ej. `MGT-001-00001`: cada técnico numera sus OT desde 1), editar mientras esté abierta. |
| `POST /api/work-orders/:id/status` | `IN_PROGRESS`, `ON_HOLD` o `CANCELLED` (con `reason`). |
| `POST /api/work-orders/:id/complete` | Cierre: `chargedAmount`, checklist (los ítems obligatorios se exigen; un ítem *foto* obligatorio necesita una evidencia con su `checklistKey`), estado del equipo y próximo mantenimiento. Devenga la comisión de Magenta con el esquema del mes del cierre (hora del servidor). Cerrar dos veces no cobra dos veces. |
| `POST /api/work-orders/:id/evidence` | Foto de evidencia (multipart: `file` + `id` UUID del teléfono, `stage`, `checklistKey`, `caption`, `takenAt`). Hasta 8 MB y 30 por OT; va a Cloudinary (`magenta/evidencias/...`). Reintentar con el mismo `id` no la duplica. |
| `DELETE /api/work-orders/:id/evidence/:evidenceId` | Quita una foto (y el archivo). |
| `PUT /api/work-orders/:id/signature` | Firma del cliente (PNG multipart, hasta 0,5 MB); volver a firmar la reemplaza. |
| `POST /api/work-orders/:id/report-link` | Enlace del informe para el cliente (solo OT terminadas). Token aleatorio de 256 bits que vence a los 90 días; si hay uno vigente, devuelve el mismo. |
| `DELETE /api/work-orders/:id/report-link` | Desactiva el enlace del informe. |
| `GET /api/public/reports/:token` | **Público.** Informe de la OT para el cliente, sin cuenta: checklist, fotos, hallazgos, firma y equipo. **No lleva el valor cobrado, los costos, la comisión ni la descripción interna.** 404 si no existe o se desactivó; 410 si venció. |
| `POST /api/public/reports/:token/rating` | **Público.** Calificación del cliente (`score` 1-5, `comment` opcional), una sola vez por OT. Las OT de Shotra se califican en Shotra (409). |
| `/api/work-orders/:id/costs` | Costos de la OT (mano de obra, repuestos, desplazamiento, otros); también después del cierre. |
| `GET /api/parts/availability` · `GET /api/parts?q=&storeId=` · `POST /api/parts/quote` | **Repuestos** de almacenes que usan InOut (`INOUT_API_URL`, red interna): si se muestra el buscador en la ciudad del técnico (`PARTS_MIN_STORES`, 1 por defecto), búsqueda y cotización con el precio, la entrega y las formas de pago del almacén. Sin InOut, 503 y la orden sigue igual. |
| `/api/work-orders/:id/part-orders` | Pedir un repuesto desde la orden (`POST`, con `id` del teléfono: repetir no pide dos veces), verlos con su estado actual (`GET`) y `POST /:partOrderId/received`. Al recibirlo, el técnico o el almacén, entra **una sola vez** el costo (repuestos y domicilio). Si el total cambió, 409 `PRICE_CHANGED`. Un cron cada 15 min revisa los abiertos. Reglas en `docs/REPUESTOS.md`. |
| `GET /api/work-orders/summary?period=YYYY-MM` | OT cerradas en el mes, ingresos, costos, comisión y utilidad. |
| `GET /api/commissions/statement` | Estado de cuenta: acumulado (por facturar), facturado (por pagar en FactoNet), pagado, mínimo y próximo corte. Con tope mensual (`monthlyCap`), `capUsage` trae lo que lleva cada técnico en el mes. |

Sin conexión: las altas (`clients`, `equipment`, `work-orders`, `costs`) aceptan el `id` (UUID) generado en el teléfono; reenviarlas devuelve el registro existente. Los cambios de estado y el cierre también se pueden reenviar sin efecto doble.

### Facturación de la comisión

Al registrarse, Authoriza le crea al técnico su **contrato de uso** (paquete `MAGENTA COMISIONES`) con `tecnicoMagenta` ligado a él. `src/billing/` hace el resto:

- Desde el día de corte (5 días antes del día 1, hora de Colombia) y hasta fin de mes, corre a diario a las 6:00: a cada técnico cuyo acumulado (`ACCRUED`, de cualquier mes) supere el mínimo del esquema le emite **una** factura en Authoriza, ligada a su contrato de uso (`POST /api/auth/internal/usage-contract` y `POST /api/invoices`). Quien no llega al mínimo sigue acumulando.
- Los cargos se reservan (`invoicedPeriodKey`) antes de llamar a Authoriza y se liberan si falla: no se factura dos veces.
- Cada 2 horas concilia los pagos: factura `Paid` en Authoriza → cargos `PAID`.
- Impago: el ciclo de Authoriza suspende el contrato (día de pago + 15) y lo cancela (+ 20), con lo que se desactiva `tecnicoMagenta`.

Fotos y firma solo se cambian mientras la OT está abierta; en una OT terminada o cancelada quedan fijas. Necesitan las variables `CLOUDINARY_*` (la misma cuenta de Shotra).

Pendiente: el puente con Shotra.

## Modelo de datos

- `Technician`: extiende al usuario de Authoriza (`authorizaUserId` = `sub` del JWT). `accountNumber` es su número de cuenta, fijo, que va en todos los códigos que Magenta genera para él (`MGT-001-…`); en la fase 2 una empresa tendrá el suyo.
- `Client` y `Equipment`: clientes del técnico y hoja de vida de sus equipos.
- `EquipmentType`: plantilla de campos y checklist por tipo de equipo (`technicianId` null = global).
- `WorkOrder`: la OT. `source` = `DIRECT` o `SHOTRA` (con `shotraContractId`). Evidencias en `WorkOrderEvidence`; costos en `WorkOrderCost`.
- `CommissionRule` y `CommissionCharge`: comisión de Magenta, devengada al pasar la OT a `COMPLETED`. Las tasas y el umbral se configuran por mes en **Authoriza → Configuración → Comisiones**; `CommissionSchemeSource` lee el esquema vigente (`/api/commission-schemes/internal/active?application=MAGENTA`), lo guarda en caché y copia el del mes en curso a `commission_rules`, que solo es el respaldo si Authoriza no responde. El cálculo está en `src/commissions/commission-calc.ts`. El **tope mensual por técnico** (`monthlyCap` del esquema) se aplica al cerrar la OT, con un bloqueo por cuenta, técnico y mes para que dos cierres a la vez no lo pasen: `uncappedAmount` guarda lo que habría sido, y un cargo que queda en cero nace `WAIVED` y no se factura.

Los id son UUID que la app puede generar sin conexión; la sincronización hace upsert por id.

## Despliegue

Producción: contenedor `cyclonet-magenta-api` en el EC2 del ecosistema, detrás de nginx en `https://api.cyclonet.com.co/api/magenta/`, con la base `MagentaDB` en RDS. Cada merge a `master` despliega con `.github/workflows/deploy.yml`: pull, build, `prisma migrate deploy` y verificación de `/api/health`.

Pasos del primer despliegue (bases de datos, compose y `.env` del servidor, nginx, secreto `EC2_SSH_KEY`): [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md).

Desplegado el 4 de diciembre de 2026:

- [x] App **Magenta**, rol `tecnicoMagenta` y paquete **MAGENTA COMISIONES** en Authoriza (seeds; se crean al arrancar Authoriza).
- [x] Registro de técnicos en Authoriza (`/api/auth/register-magenta`, `verify-magenta`, `activate-magenta`): acceso base sin paquete.
- [x] Bases `MagentaDB` (migración inicial y seed aplicados) y `magenta_staging` en RDS.
- [x] Servicio `magenta-api` en el compose y `MAGENTA_DATABASE_URL` en el `.env` del servidor.
- [x] Bloque `/api/magenta/` de nginx aplicado en el servidor.
- [x] Secreto `EC2_SSH_KEY` en el repo; el workflow de despliegue corre en verde.

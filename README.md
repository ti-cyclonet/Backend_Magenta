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
| `/api/clients` | Listar (`q`, `includeArchived`), ver (con equipos y últimas OT), crear, editar, archivar (`DELETE`). |
| `/api/equipment-types` | Tipos globales más los propios. Crear y editar solo los propios. |
| `/api/equipment` | Listar (`clientId`, `typeId`, `status`, `q`, `dueBefore` para mantenimientos vencidos), hoja de vida (`GET :id`), crear, editar, archivar. Los `attributes` se validan contra los campos del tipo. |
| `/api/work-orders` | Listar (`status`, `clientId`, `equipmentId`; `from`/`to` = agenda), ver (con costos, comisión y `totals`), crear (código `MGT-<cuenta>-<consecutivo>`, p. ej. `MGT-001-00001`: cada técnico numera sus OT desde 1), editar mientras esté abierta. |
| `POST /api/work-orders/:id/status` | `IN_PROGRESS`, `ON_HOLD` o `CANCELLED` (con `reason`). |
| `POST /api/work-orders/:id/complete` | Cierre: `chargedAmount`, checklist (los ítems obligatorios se exigen, salvo las fotos), estado del equipo y próximo mantenimiento. Devenga la comisión de Magenta con el esquema del mes del cierre (hora del servidor). Cerrar dos veces no cobra dos veces. |
| `/api/work-orders/:id/costs` | Costos de la OT (mano de obra, repuestos, desplazamiento, otros); también después del cierre. |
| `GET /api/work-orders/summary?period=YYYY-MM` | OT cerradas en el mes, ingresos, costos, comisión y utilidad. |

Sin conexión: las altas (`clients`, `equipment`, `work-orders`, `costs`) aceptan el `id` (UUID) generado en el teléfono; reenviarlas devuelve el registro existente. Los cambios de estado y el cierre también se pueden reenviar sin efecto doble.

Pendiente: evidencias (fotos y firma), facturación de la comisión en Authoriza al superar el umbral y el puente con Shotra.

## Modelo de datos

- `Technician`: extiende al usuario de Authoriza (`authorizaUserId` = `sub` del JWT). `accountNumber` es su número de cuenta, fijo, que va en todos los códigos que Magenta genera para él (`MGT-001-…`); en la fase 2 una empresa tendrá el suyo.
- `Client` y `Equipment`: clientes del técnico y hoja de vida de sus equipos.
- `EquipmentType`: plantilla de campos y checklist por tipo de equipo (`technicianId` null = global).
- `WorkOrder`: la OT. `source` = `DIRECT` o `SHOTRA` (con `shotraContractId`). Evidencias en `WorkOrderEvidence`; costos en `WorkOrderCost`.
- `CommissionRule` y `CommissionCharge`: comisión de Magenta, devengada al pasar la OT a `COMPLETED`. Las tasas y el umbral se configuran por mes en **Authoriza → Configuración → Comisiones**; `CommissionSchemeSource` lee el esquema vigente (`/api/commission-schemes/internal/active?application=MAGENTA`), lo guarda en caché y copia el del mes en curso a `commission_rules`, que solo es el respaldo si Authoriza no responde. El cálculo está en `src/commissions/commission-calc.ts`.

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

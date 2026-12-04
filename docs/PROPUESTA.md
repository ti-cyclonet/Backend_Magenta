# Magenta: propuesta de producto

> Acordada el 2 de diciembre de 2026. Fuente de verdad de las decisiones de producto de Magenta.
> La marca vive en `Frontend_Magenta/docs/marca/MAGENTA_MARCA.md`.

## Qué es

**Magenta** (*Maintenance General Tasks*) es la herramienta de trabajo del técnico de mantenimiento, para cualquier tipo de equipo: aires acondicionados, ascensores, puertas eléctricas, bombas de agua y de aire, CCTV, computadores, vehículos, etc. Ofrece organización, control, versatilidad e indicadores.

**Shotra le consigue el trabajo al técnico; Magenta le ayuda a hacerlo y a administrarlo; Authoriza y FactoNet cobran.**

El técnico usa Magenta con **todos** sus trabajos: los que le llegan por Shotra y los de sus clientes propios, que no pasan por Shotra.

## Decisiones

| # | Tema | Decisión |
|---|---|---|
| 1 | Público del MVP | **Técnico independiente.** Las empresas con varios técnicos quedan para la fase 2. |
| 2 | App del técnico | **PWA Angular** sobre `Frontend_Magenta`, con trabajo sin conexión. Se retiran el SSR y el prerender heredados de la plantilla. |
| 3 | Tienda e inventario | Si el técnico maneja inventario de repuestos, se apoya en **InOut** en vez de construirlo de nuevo (fase 3). |
| 4 | Cobro de Magenta | **Comisión pequeña por trabajo realizado** (ver abajo). |
| 5 | Facturación del técnico a sus clientes | **Se deja para después.** No está en el MVP. |
| 6 | Paquetes | **No hay paquete gratuito** (ni en Magenta ni en Shotra). Al registrarse, el técnico recibe el rol `tecnicoMagenta` sin contrato, usa **toda la app** y paga la comisión desde el primer trabajo. Los paquetes son opcionales y **solo suman beneficios** (ver abajo). Decidido el 2 de diciembre de 2026. |

## El centro: el equipo y su hoja de vida

Cada equipo pertenece a un cliente y guarda su historial: órdenes de trabajo, fotos, costos y próximo mantenimiento.

Para atender cualquier tipo de equipo sin programar un módulo por cada uno, hay **plantillas por tipo de equipo** (`EquipmentType`): campos propios (BTU, placa, paradas...) y checklist de mantenimiento. CycloNet siembra los tipos comunes y el técnico puede crear los suyos.

## Módulos

| Módulo | Contenido | Fase |
|---|---|---|
| Clientes | Clientes del técnico, propios o llegados por Shotra. | 1 |
| Equipos | Hoja de vida por equipo, con plantilla por tipo. | 1 |
| Agenda / OT | Órdenes de trabajo correctivas, preventivas, de instalación y de inspección. | 1 |
| Evidencias | Fotos de antes, durante y después, checklist, firma del cliente. Las mejores pueden pasar al portafolio de Shotra. | 1 |
| Costos y utilidad | Mano de obra, repuestos y desplazamiento contra el valor cobrado: utilidad por OT, por cliente y por mes. | 1 |
| Sin conexión | La OT, el checklist y las fotos se guardan en el teléfono y se sincronizan al volver la señal. | 1 |
| Puente con Shotra | Un contrato firmado en Shotra crea la OT en Magenta; cerrar la OT marca el contrato como entregado. | 1 |
| Mantenimiento preventivo | Planes recurrentes que generan las OT solas. | 2 |
| Informe y calificación del cliente | Informe PDF por enlace y calificación para clientes propios. Los de Shotra se califican en Shotra. | 2 |
| Ranking e indicadores | OT a tiempo, tiempo de respuesta, fallas repetidas por equipo, MTBF/MTTR, utilidad, calificación. | 2 |
| Empresas | Varios técnicos, asignación, mapa. | 2 |
| Pagos en línea | Mercado Pago Split 1:1 (diseño en `.kiro/specs/mercadopago-pagos-en-linea`, carpeta de trabajo CycloNet). | 3 |
| Tienda / repuestos | Apoyada en InOut. | 3 |
| Facturación a clientes | Cuenta de cobro o factura electrónica DIAN. | Después |

## Conexión con el ecosistema

```
Shotra ── contrato firmado ──────────► Magenta crea la OT (source = SHOTRA, shotraContractId)
Shotra ◄── OT terminada + evidencias ── Magenta (contrato → PENDING_CONFIRMATION)
Authoriza: login, rol tecnicoMagenta, contrato y facturas de la comisión de Magenta
FactoNet: el técnico paga ahí las facturas de Authoriza
```

- **Cada sistema es dueño de una cosa:** Shotra, del contrato, su comisión y su calificación; Magenta, de la ejecución de la OT. Se unen por `shotraContractId`.
- Las llamadas entre backends van por la red interna de Docker con `INTERNAL_API_KEY` (cabecera `x-internal-key`).

## Cobro de Magenta: comisión por trabajo realizado

Magenta cobra por los beneficios de la herramienta, no por conseguir el trabajo.

- **Cuándo:** al pasar una OT a `COMPLETED` con valor cobrado (`chargedAmount`) mayor que cero. Una OT cancelada o sin valor no genera cargo.
- **A quién:** al técnico, por **todas** sus OT, vengan de Shotra o de clientes propios.
- **Cuánto:** lo configura el administrador en **Authoriza → Configuración → Comisiones**, por periodo (mes), junto con las de Shotra e InOut. Valor inicial: **2 %** del valor cobrado, con tope de **$10.000 COP por OT** (por confirmar). Se aplica el esquema del mes en que se cierra la OT, y los cambios no son retroactivos.
- **Facturación:** igual que en Shotra. Los cargos se acumulan por mes (`CommissionCharge`) y se facturan en Authoriza al superar el umbral mensual del esquema; si no se supera, pasan al mes siguiente. El contrato `MAGENTA COMISIONES` se crea en Authoriza la primera vez. El técnico paga en FactoNet.

### Doble cobro (explícito)

En un trabajo conseguido por Shotra, **el técnico paga dos comisiones distintas** sobre el mismo servicio:

| Quién cobra | Por qué | Cuánto (hoy) |
|---|---|---|
| **Shotra** | Intermediación: le consiguió el contrato. | 10 % (plan FREE) o 5 % (plan PRO), tope $50.000 por contrato |
| **Magenta** | Uso de la herramienta para ejecutar y administrar el trabajo. | 2 %, tope $10.000 por OT (propuesto) |

Ejemplo: un mantenimiento de aire de **$150.000** conseguido por Shotra (plan FREE) le cuesta al técnico **$15.000** de Shotra **+ $3.000** de Magenta = **$18.000** (12 %). El mismo trabajo con un cliente propio solo paga los **$3.000** de Magenta.

Son dos facturas separadas en Authoriza (una por cada contrato de comisiones), y así debe verlo el técnico en su estado de cuenta. Se cobran dos veces porque son dos servicios distintos, no por error.

## Paquetes: beneficios que suman

- **Acceso base (plan `BASE`, sin paquete):** toda la app, comisión estándar desde el primer trabajo. Se da al registrarse (`POST /api/auth/register-magenta` o `activate-magenta` en Authoriza) con el rol `tecnicoMagenta` y `adminInvoices` (para pagar en FactoNet), sin contrato.
- **Paquetes de beneficios (opcionales, de pago mensual):** nunca habilitan ni recortan funciones. Ideas acordadas para más adelante:
  - Ahorro en comisión (tasa menor), mostrando desde cuánto facturado al mes el paquete se paga solo.
  - Extras: informes con la marca del técnico, recordatorios automáticos a sus clientes, más espacio para fotos.
  - **Paquete combinado del ecosistema (Shotra + Magenta), fase 2:** comisión de Magenta en 0 % en las OT que vienen de Shotra, lo que elimina el doble cobro para quien lo pague.
- Si un paquete de beneficios se cancela, el técnico vuelve al acceso base; no pierde la app.

### Riesgo conocido

En las OT con clientes propios, el valor cobrado lo declara el técnico, así que puede declarar menos. Lo mitigan la firma del cliente sobre la OT y el informe que recibe el cliente con el valor (fase 2). En las OT de Shotra, el valor se toma del `agreedPrice` del contrato.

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
| 1 | Público del MVP | **Técnico independiente.** Las empresas con varios técnicos se agregaron en la fase 2 (`EMPRESAS.md`). |
| 2 | App del técnico | **PWA Angular** sobre `Frontend_Magenta`, con trabajo sin conexión. Se retiran el SSR y el prerender heredados de la plantilla. |
| 3 | Tienda e inventario | Si el técnico maneja inventario de repuestos, se apoya en **InOut** en vez de construirlo de nuevo (fase 3). |
| 4 | Cobro de Magenta | **Comisión pequeña por trabajo realizado** (ver abajo). |
| 5 | Facturación del técnico a sus clientes | **Cuenta de cobro: hecha** (diciembre de 2026). La factura electrónica DIAN se deja para después. |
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
| Empresas | Equipo de trabajo por invitación y asignación de órdenes: hecho. Control por técnico y mapa del día: hechos. Ver `EMPRESAS.md`. | 2 |
| Pagos en línea | Mercado Pago Split 1:1 (diseño en `.kiro/specs/mercadopago-pagos-en-linea`, carpeta de trabajo CycloNet). | 3 |
| Tienda / repuestos | Comprar en almacenes de InOut desde la orden (construido: ver `REPUESTOS.md`). Faltan favoritos e inventario propio. | 3 |
| Cuentas de cobro a clientes | Por OT terminada, con consecutivo del técnico, enlace público y PDF. No es factura electrónica ni cambia la comisión. | Hecha |
| Factura electrónica DIAN | Para los técnicos obligados a facturar. | Después |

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
- **A quién:** al dueño de la OT, por **todas** las suyas, vengan de Shotra o de clientes propios. Si la OT es de una empresa, paga la empresa, no el técnico que la hizo.
- **Cuánto:** lo configura el administrador en **Authoriza → Configuración → Comisiones**, por periodo (mes), junto con las de Shotra e InOut. Valor inicial: **2 %** del valor cobrado, con tope de **$10.000 COP por OT** y de **$50.000 COP al mes por técnico** (decidido el 22 de diciembre de 2026). Se aplica el esquema del mes en que se cierra la OT, y los cambios no son retroactivos.
- **Tope mensual por técnico:** en cada cuenta se suma por separado lo que terminó cada persona (el técnico que tiene la orden, o el dueño). Al llegar al tope, sus demás órdenes del mes no pagan; la que lo cruza paga solo lo que falta. El independiente tiene un tope. Lo que un técnico hace para su empresa y sus trabajos propios suman aparte, porque los paga una cuenta distinta. Las comisiones ya cobradas no se recalculan. Se deja vacío en Authoriza para no tener tope.
- **Contrato de uso:** al registrarse, Authoriza le crea al técnico su contrato de uso (paquete `MAGENTA COMISIONES`, valor 0, mensual, día de pago 1), con el rol `tecnicoMagenta` ligado a él.
- **Facturación:** igual que en Shotra. Los cargos (`CommissionCharge`) se acumulan; desde el día de corte (5 días antes del día 1, hora de Colombia), a quien supere el mínimo del esquema ($12.000 al inicio) se le emite una factura en Authoriza ligada a su contrato de uso, con todo lo acumulado. Si no llega al mínimo, sigue acumulando. El técnico paga en FactoNet.
- **Impago:** el ciclo de Authoriza. A los 15 días del día de pago se suspende el contrato de uso y a los 20 se cancela, y con él se desactiva `tecnicoMagenta`: el técnico pierde el acceso a Magenta. `adminInvoices` queda activo para que pueda pagar en FactoNet.

### Doble cobro (explícito)

En un trabajo conseguido por Shotra, **el técnico paga dos comisiones distintas** sobre el mismo servicio:

| Quién cobra | Por qué | Cuánto (hoy) |
|---|---|---|
| **Shotra** | Intermediación: le consiguió el contrato. | 10 %, tope $50.000 por contrato |
| **Magenta** | Uso de la herramienta para ejecutar y administrar el trabajo. | 2 %, tope $10.000 por OT y $50.000 al mes por técnico |

Ejemplo: un mantenimiento de aire de **$150.000** conseguido por Shotra le cuesta al técnico **$15.000** de Shotra **+ $3.000** de Magenta = **$18.000** (12 %). El mismo trabajo con un cliente propio solo paga los **$3.000** de Magenta.

Son dos facturas separadas en Authoriza (una por cada contrato de uso), y así debe verlo el técnico en su estado de cuenta. Se cobran dos veces porque son dos servicios distintos, no por error.

## Sin planes

Magenta, como Shotra, **no tiene planes ni paquetes**: todos los técnicos usan la herramienta completa y pagan la misma comisión desde la primera OT. Lo que se cobra es la comisión; el contrato de uso solo es el soporte para facturarla.

### Riesgo conocido

En las OT con clientes propios, el valor cobrado lo declara el técnico, así que puede declarar menos. Lo mitigan la firma del cliente sobre la OT y el informe que recibe el cliente con el valor (fase 2). En las OT de Shotra, el valor se toma del `agreedPrice` del contrato.

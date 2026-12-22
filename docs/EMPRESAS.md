# Empresas: varios técnicos en Magenta

> Aprobada el 21 de diciembre de 2026. **Etapas 1, 2 y 3 construidas**; la 4, pendiente.

## Para quién

Un técnico que creció y ya trabaja con otros, o una empresa de mantenimiento. Necesita repartir las órdenes, ver cómo va cada una y cobrarles a sus clientes a nombre de la empresa.

## Decisiones

| # | Tema | Decisión |
|---|---|---|
| 1 | Comisión | La paga **la empresa**, por todas las órdenes de su cuenta, en una sola factura. La tarifa es la misma, con tope de $50.000 al mes por técnico. El técnico no paga por el trabajo de la empresa. |
| 2 | Cuentas | La empresa **invita** al técnico con un enlace y él acepta con **su propia cuenta** de CycloNet. Si se retira, conserva su cuenta y sus clientes. |
| 3 | Permisos | El técnico ve **solo las órdenes que le asignan**, sin utilidad, comisión ni costos de otros. La empresa ve todo. |
| 4 | Clientes propios | **Sí puede tenerlos.** La empresa no los ve, y la comisión de esos trabajos la paga él. |
| 5 | Qué es una empresa | Una cuenta normal de Magenta que **activa el equipo de trabajo**. Conserva sus clientes, equipos, órdenes, numeración y contrato de uso. |
| 6 | Agenda del técnico | **Una sola**: sus órdenes propias y las asignadas, estas con el nombre de la empresa. No tiene que cambiar de cuenta. |
| 7 | Cuántas empresas | **Una a la vez** por técnico. Quien tiene equipo no puede ser técnico de otra empresa. |
| 8 | Órdenes de Shotra | **No se asignan** a otro técnico por ahora: el cliente contrató a una persona concreta en Shotra. |

## Quién puede hacer qué, en una orden asignada

| Acción | Empresa | Técnico asignado |
|---|---|---|
| Crear, asignar, reprogramar o cancelar | Sí | No |
| Ver el cliente, la dirección, el teléfono y el equipo | Sí | Sí, los de sus órdenes |
| Iniciar, pausar, checklist, fotos, firma y terminar | Sí | Sí, también sin señal |
| Registrar costos | Sí | Sí; ve solo los que él agregó |
| Escribir el valor cobrado al terminar | Sí | Sí; si la empresa ya lo fijó, lo ve y no lo cambia |
| Ver la utilidad y la comisión | Sí | No |
| Enviar el informe al cliente | Sí | Sí |
| Hacer la cuenta de cobro | Sí | No |
| Ver indicadores | Todos, por técnico | Solo los de su trabajo propio |

Los permisos se aplican en el servidor: lo que el técnico no puede ver no sale en la respuesta.

## Reglas

- **Invitación:** el enlace sirve una vez y vence a los 7 días. La empresa lo comparte por WhatsApp o como prefiera, y puede anularlo. Quien no tiene cuenta se registra primero.
- **Al aceptar**, el técnico ve qué podrá ver la empresa. Entrar no le muestra ningún cliente: solo verá los de las órdenes que le asignen.
- **Retiro:** lo puede hacer la empresa o el técnico. Las órdenes terminadas conservan su nombre. Las programadas vuelven a quedar sin asignar. Si tiene una en curso o en pausa, la empresa la reasigna o la termina antes.
- **Técnico fijo:** un mantenimiento recurrente puede tener un técnico, y sus órdenes nacen asignadas a él. Cambiarlo no toca las órdenes ya creadas. Si se retira o se cierra el equipo de trabajo, el plan sigue sin técnico y sus órdenes nacen sin asignar. El técnico ve la orden cuando se crea, no las visitas planeadas.
- **Reasignar:** el técnico anterior deja de verla. Lo que tenga guardado sin señal se rechaza al sincronizar, con un aviso claro.
- **Sin asignar:** una orden abierta de la empresa que no tiene técnico. Si la hace el dueño, queda asignada a él mismo («La hago yo»), también cuando la inicia o la termina sin haberla asignado. Las de Shotra siempre son del dueño.
- **Informe al cliente:** muestra el nombre de la empresa y el del técnico que hizo el trabajo.
- **Impago:** si a la empresa le suspenden el acceso, sus técnicos terminan las órdenes que ya tienen, y la empresa no puede asignar más. Sus mantenimientos recurrentes tampoco crean órdenes hasta que se ponga al día. Si el suspendido es el técnico por su comisión propia, pierde el acceso a Magenta, incluidas las órdenes de la empresa.

## Cómo se construye

- **Authoriza no cambia.** Todos usan el rol `tecnicoMagenta` y su contrato de uso. No hace falta crear `adminMagenta` ni usar `user_dependencies`, que cambiaría el `tenantId` del token.
- **La facturación no cambia.** El cargo ya se guarda a nombre del dueño de la orden (`technicianId`), que será la empresa.
- **Datos:** `Technician.teamName` (con nombre, la cuenta es una empresa), tabla `TeamMember` (empresa, técnico, estado, fechas), tabla `TeamInvitation` (token, vencimiento, uso) `WorkOrder.assignedTechnicianId` y `agreedAmount` (el valor que fija la empresa), y `WorkOrderCost.addedById`.
- **Acceso:** Órdenes, evidencias, costos e informe usan una regla única (`team/order-access.ts`, `visibleTo`): dueño de la orden, o técnico asignado con vínculo activo. Clientes, equipos, planes, cobros y comisiones siguen solo para el dueño.
- **Clave al terminar:** la orden y la comisión deben escribirse con el dueño, nunca con quien la termina.

## Etapas

1. **Equipo de trabajo:** activar la empresa, invitar, aceptar, ver y retirar técnicos.
2. **Asignación:** asignar y reasignar, agenda única del técnico, permisos y trabajo sin señal. Se publica junto con la 1, que sola no sirve de mucho.
3. **Control:** agenda e indicadores por técnico, y órdenes sin asignar. Los filtros solo recorren órdenes de la empresa: no muestran los clientes propios del técnico.
4. **Mapa** de las órdenes del día (hecho): se ven por zona y se asignan desde ahí. El punto se marca a mano en el cliente o en la orden; las direcciones no se envían a ningún servicio para buscarlas. Usa la ubicación de cada orden, **no la del técnico**: seguir a una persona exige su autorización y se decidiría aparte.

## Pago a los técnicos

Construido aparte: ver `PAGO_TECNICOS.md`.

## Fuera de esta versión

Un segundo administrador, asignar varios técnicos a una orden, asignar órdenes de Shotra y estar en varias empresas.

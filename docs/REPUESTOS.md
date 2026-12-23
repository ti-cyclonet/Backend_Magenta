# Repuestos: comprar en almacenes de InOut desde la orden

> **Aprobada el 22 de diciembre de 2026. La etapa 1 está construida** y aparece sola en cada ciudad cuando hay almacenes suficientes. Las etapas 2 y 3 siguen pendientes.

## Qué resuelve

Al técnico le falta un repuesto en mitad de un trabajo. Hoy llama a varios almacenes, compra, y después tiene que acordarse de escribir el costo en la orden. Si lo olvida, su utilidad queda mal.

Con esto busca el repuesto **desde la orden**, lo pide a un almacén que usa InOut, y el costo queda en la orden cuando lo recibe.

El almacén gana clientes sin hacer nada distinto: el pedido le llega a InOut como cualquier otro de su tienda en línea.

## De dónde se parte

**InOut ya tiene** tienda en línea con precios y existencias, pedidos que reservan el inventario, formas de pago por negocio, recoger o domicilio (también con Shotra) y un enlace de seguimiento. **Magenta ya tiene** los costos por orden, con el tipo «Repuestos».

Falta unirlos. No se construye otro inventario ni otra tienda.

**El límite real es la oferta:** el 22 de diciembre de 2026, la vitrina pública de InOut tenía **3 tiendas y 11 artículos**. Sin almacenes de repuestos, el buscador saldría vacío. Por eso el buscador no se muestra hasta que haya almacenes (ver «Cuándo se enciende»).

## Decisiones

| # | Tema | Decisión | Por qué |
|---|---|---|---|
| 1 | Qué es la tienda | El técnico **compra** a almacenes que usan InOut. Magenta no vende ni guarda inventario. | Aprovecha lo que ya existe. |
| 2 | Qué almacenes salen | Solo los que activen en InOut **«Vender a técnicos de Magenta»**, y de ellos solo los artículos que marquen como repuesto o insumo. No se ofrece a restaurante, moda, belleza, salud ni deportes. | El almacén decide, y el técnico no ve restaurantes ni ropa. |
| 3 | Quién cobra | El técnico le paga **directo al almacén**, con las formas de pago de esa tienda. Magenta no toca el dinero. | Sirve sin esperar la cuenta de Mercado Pago. |
| 4 | Cuándo entra el costo | Al **recibir** el repuesto: el almacén lo marca entregado o el técnico toca «Ya lo recibí», lo primero que ocurra. | Un pedido cancelado nunca queda como costo. |
| 5 | Cuánto cobra Magenta | **Nada** por la compra, ni al técnico ni al almacén. | Primero hay que atraer almacenes. Los ingresos llegan por el plan de InOut que ellos pagan. |
| 6 | Técnico de una empresa | Puede pedir en sus órdenes asignadas y **paga él**. La empresa ve el costo y se lo reembolsa en la liquidación. | Es la regla actual de los costos y los ajustes. |
| 7 | A dónde se entrega | Recoger en el almacén o en la dirección **del técnico**. Al lugar del trabajo, solo si lo elige en ese pedido. | La dirección es un dato del cliente y se le entregaría al almacén. |

## Cómo lo ve el técnico

1. En la orden, junto a **Agregar costo**, toca **Buscar repuesto**.
2. Escribe lo que necesita, por ejemplo «capacitor 35». Ve foto, precio, almacén, ciudad y si hay existencias. Primero salen los de su ciudad.
3. Elige cantidad, entrega y forma de pago, y confirma. Un pedido es para **un solo almacén**.
4. La orden muestra **Repuestos pedidos** con su estado y el enlace para pagar o hacer seguimiento.
5. Al recibirlo, el costo aparece en la orden. Si termina la orden con un pedido pendiente, la app se lo recuerda.

## Reglas

- **Precio:** lo pone el servidor de InOut al confirmar. Si cambió desde la búsqueda, el técnico lo ve antes de aceptar.
- **Costo:** es el total pagado, con IVA. El domicilio entra como costo de transporte. El técnico puede corregirlo.
- **Una sola vez:** marcar recibido dos veces, o el técnico y el almacén a la vez, no duplica el costo.
- **Cancelar:** se hace con el almacén. Si cancela, el pedido queda cancelado en la orden y no suma.
- **Sin señal:** buscar y pedir necesitan conexión, porque el precio y las existencias cambian. Los pedidos ya hechos sí se ven.
- **Cliente final:** no ve en qué almacén se compró ni cuánto costó.
- **Garantías y devoluciones:** responde el almacén, que es quien vende. Magenta muestra su nombre, NIT y contacto antes de confirmar.
- **Datos personales:** el almacén recibe el nombre, el teléfono y la dirección de entrega del técnico. Él acepta en cada pedido los términos de la tienda, como cualquier comprador de InOut.
- **Comisión de Magenta:** no cambia. Se sigue calculando sobre el valor cobrado al cliente, que ya incluye los repuestos.

## Cómo está construida

- **InOut (API), módulo `magenta-parts`:** `GET/PATCH /magenta-sales` guarda el interruptor y la ciudad (exige nombre, NIT y teléfono del negocio). `internal/magenta/*` (con `x-internal-key`) da disponibilidad por ciudad, búsqueda, cotización, pedido y estado, solo de los almacenes participantes y sin costos. El pedido usa el flujo de la tienda en línea, con origen `MAGENTA` y `externalRef` = id del pedido en Magenta, que evita repetirlo.
- **InOut (panel):** MarketPlace → configuración de ventas → «Vender a técnicos de Magenta» (según el sector del contrato), donde se marcan los artículos; también se marcan al editar cada uno. Y la marca «Magenta» en los pedidos. `?legal=terms` o `?legal=habeasData` en la dirección de la tienda abre el documento.
- **Magenta (API):** tabla `PartOrder` (orden, comprador, almacén, código y enlace de seguimiento, artículos, total, estado y costo creado). Consulta el estado en InOut al abrir la orden y cada 15 minutos (hasta 60 días). Si la respuesta del almacén se pierde, el pedido queda «Por confirmar» y se resuelve solo.
- **Magenta (app):** `/ordenes/:id/repuestos` (buscar y confirmar), bloque «Repuestos pedidos» en la orden y recordatorio al terminarla.
- **Versión de los documentos legales:** `STORE_LEGAL_VERSIONS` en la API de InOut debe ser igual a `LEGAL_VERSIONS` del panel. Si cambia una, cambie la otra.
- **Authoriza y Shotra** no cambian.
- Si InOut no responde, la orden funciona igual y solo falla el buscador, con un aviso.

**Requisito previo (hecho el 22 de diciembre de 2026):** el catálogo público de InOut ya no entrega costos, márgenes ni proveedores.

## Etapas

1. **Comprar desde la orden (construida):** todo lo descrito arriba.
2. **Comprar más rápido:** almacenes favoritos, repetir un pedido y sugerencias según el tipo de equipo.
3. **Inventario propio:** para el técnico o la empresa que guarda repuestos y también usa InOut: descontarlos al usarlos en una orden. Se decide según lo que pidan los primeros usuarios.

## Cuándo se enciende

Por ciudad, cuando tenga al menos **3 almacenes** participantes con existencias. Se enciende y se apaga solo, sin tocar el servidor. Se cuenta la ciudad del perfil del técnico; si no la escribió, basta con que alguna ciudad los tenga. El número se ajusta con `PARTS_MIN_STORES` en el backend de Magenta. Conseguirlos es trabajo comercial y conviene empezarlo antes del lanzamiento de 2027.

## Riesgos

| Riesgo | Cómo se reduce |
|---|---|
| No hay almacenes | Se construye solo la etapa 1 y se enciende por ciudad. |
| El almacén no actualiza sus existencias | Puede cancelar el pedido, y el costo no entra. |
| El técnico pide y no recoge | Cada tienda decide si exige anticipo, como hoy. |
| Reclamos por un repuesto malo | Queda claro quién vende antes de confirmar. |

## Fuera de esta versión

Carrito con varios almacenes, comparar cotizaciones, crédito, comisión a los almacenes, publicidad y que la empresa apruebe cada compra.

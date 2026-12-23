# Cobro en línea con Mercado Pago

Estado: **construido y apagado**. La app muestra «Próximamente» hasta que CycloNet S.A.S. tenga su cuenta de Mercado Pago. Probado solo contra un Mercado Pago simulado: falta una prueba con usuarios de prueba y un pago real.

## Cómo funciona

1. El técnico (o la empresa) conecta **su propia** cuenta de Mercado Pago en Mi cuenta → Pagos en línea y acepta las tarifas.
2. Con la orden terminada toca **Cobrar en línea**: muestra un QR o envía el enlace. Vale 7 días.
3. El cliente le paga directo a él. Mercado Pago separa la comisión de Magenta (`marketplace_fee`) y la deja en la cuenta de CycloNet.
4. La orden queda pagada sola, con su cuenta de cobro si la tiene.

Solo cobra el dueño de la orden, no el técnico asignado. Las órdenes de Shotra no: se pagan allá.

## Reglas de la comisión

La comisión es la misma del cierre (2 %, con el tope mensual). Nunca se cobra dos veces:

| Momento | `CommissionCharge` |
|---|---|
| Cobro abierto | `ACCRUED` con `onlineChargeId`: **el corte mensual no la factura** |
| Pagado | `PAID` |
| Anulado o vencido | se suelta `onlineChargeId` y vuelve al corte |
| Devuelto o contracargo | `WAIVED` (Mercado Pago devuelve la comisión en proporción) |
| Ya estaba facturada al cobrar | el cobro sale con comisión 0 |

Caso que exige revisión a mano: un pago que llega después de anulado o vencido el cobro, cuando su comisión ya se facturó. Queda un `ERROR` en el log con el valor que hay que devolver.

Las devoluciones las hace el técnico desde Mercado Pago. Las **parciales** no cambian la orden ni la comisión.

## Endpoints

| Ruta | Qué hace |
|---|---|
| `GET /api/online-payments` | Si está encendido, si la cuenta está conectada, tasa y tope |
| `POST /api/online-payments/connect` | `{ accept: true }` → página de Mercado Pago |
| `GET /api/online-payments/callback` | Vuelta de Mercado Pago (pública, `state` firmado, 15 min) |
| `DELETE /api/online-payments/connection` | Desconecta (no con cobros abiertos) |
| `GET / POST / DELETE /api/work-orders/:id/online-charge` | Ver (consulta el pago), crear y anular |
| `POST /api/online-payments/webhook` | Avisos de Mercado Pago (públicos, firma `x-signature`) |

El aviso no se cree: solo dice qué pago cambió, y el estado y el valor se consultan en Mercado Pago. Si se pierde un aviso, lo encuentran la pantalla abierta o la revisión de cada 2 horas, que también cierra los vencidos. Los accesos (180 días) se renuevan a diario cuando les faltan 30 días.

## Encenderlo

1. En Mercado Pago, con la cuenta de **CycloNet S.A.S.** (recibe la comisión; cambiarla después obliga a todos a reconectar), crear una aplicación de Checkout Pro, modelo marketplace.
2. URL de redirección: `https://api.cyclonet.com.co/api/magenta/online-payments/callback`. No active PKCE.
3. Webhooks: evento **Pagos**, `https://api.cyclonet.com.co/api/magenta/online-payments/webhook`, y copiar la clave secreta.
4. En el servidor, agregar al servicio de Magenta (`.env` **y** `environment` del compose): `MERCADOPAGO_ENABLED=true`, `MERCADOPAGO_CLIENT_ID`, `MERCADOPAGO_CLIENT_SECRET`, `MERCADOPAGO_WEBHOOK_SECRET`, `PAYMENT_TOKENS_KEY` (`openssl rand -hex 32`), `MAGENTA_PUBLIC_API_URL=https://api.cyclonet.com.co/api/magenta`. Recrear el contenedor.
5. Probar con usuarios de prueba y luego con un pago real pequeño. Comprobar: firma del aviso, comisión recibida, anular un enlace (vencer la preferencia con `PUT`, que la documentación no confirma) y devolver un pago.

Sin una de esas variables sigue apagado. Con `MERCADOPAGO_ENABLED=false` se apaga de nuevo, y los cobros abiertos no se actualizan hasta encenderlo.

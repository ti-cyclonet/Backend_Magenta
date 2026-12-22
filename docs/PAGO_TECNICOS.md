# Pago a técnicos

> Construido el 21 de diciembre de 2026. Complementa `EMPRESAS.md`.

Lo que una **empresa** le paga a **su técnico** por las órdenes que terminó. Es aparte de la comisión de Magenta y no la cambia. Magenta calcula y lleva la cuenta: **no mueve dinero** y no reemplaza la nómina ni los documentos tributarios.

## Reglas

- **Tarifa general** de la empresa y, si hace falta, **una propia por técnico**. Puede ser un valor fijo por orden, o un porcentaje de lo cobrado o de lo cobrado menos los costos (con mínimo cero).
- **La tarifa se guarda al terminar la orden.** Cambiarla después no cambia lo ya trabajado. Si no había tarifa, la orden toma la primera que se defina.
- **Valor especial:** la empresa puede escribir otro valor para una orden sin liquidar.
- Mientras la orden no se liquide, el pago **sigue los costos** (un repuesto se puede registrar después del cierre).
- **Liquidación:** junta órdenes de un técnico, con un ajuste opcional y su motivo (bono, reembolso, anticipo). Congela los valores. Una orden está en una sola liquidación.
- Estados: pendiente, pagada o anulada. Anularla devuelve las órdenes a «por liquidar»; una pagada se marca primero como no pagada.
- **Retiro:** lo que se le debe a un técnico retirado sigue disponible para la empresa y para él.
- **Utilidad:** el pago al técnico se resta en la orden, el resumen del mes y los indicadores. No hay que registrarlo como costo de mano de obra, porque se restaría dos veces.

## Qué ve el técnico

Su tarifa, el pago de cada orden terminada y sus liquidaciones. No ve la utilidad, la comisión ni los costos de otros. Si la tarifa es sobre lo cobrado menos los costos, puede deducir el total de costos: la app se lo advierte a la empresa.

## Datos

`TechnicianPay` (una por orden asignada y terminada), `TechnicianSettlement`, y las tarifas en `Technician` (general) y `TeamMember` (propia). API en `src/technician-pay/`.

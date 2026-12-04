-- Consecutivo de los códigos de OT (MGT-00001). Una secuencia evita que dos
-- OT creadas a la vez reciban el mismo número.
CREATE SEQUENCE IF NOT EXISTS "work_order_code_seq" START 1;

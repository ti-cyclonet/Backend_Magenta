# Despliegue de Magenta (backend)

Magenta corre en el mismo EC2 que el resto de CycloNet (`ec2-user@3.95.90.144`), como el contenedor `cyclonet-magenta-api` en `127.0.0.1:4300`, detrás de nginx en `https://api.cyclonet.com.co/api/magenta/`. La base de datos es `MagentaDB` en la RDS compartida.

Se sigue el mismo patrón que Shotra (`deploy/DESPLIEGUE_SHOTRA.md`, en la carpeta de trabajo CycloNet). Hay que tener en cuenta dos cosas del servidor:

- `/opt/cyclonet/deploy/` **no** es una copia del `deploy/` local: su `docker-compose.prod.yml` y su `.env` se editan a mano en el servidor.
- nginx usa `/etc/nginx/conf.d/cyclonet.conf`. `deploy/nginx/cyclonet.conf` (carpeta CycloNet, no versionado) es una copia exacta: se cambia allí y después se lleva al servidor (`deploy/nginx/README.md`).

Hágalo en este orden. El paso 7 (merge a `master`) dispara el despliegue automático, así que el servidor tiene que estar listo antes.

## 1. Authoriza

Authoriza ya trae, en sus seeds, la app **Magenta**, el rol `tecnicoMagenta`, el paquete **MAGENTA COMISIONES** y el esquema de comisión de Magenta. Se crean al arrancar Authoriza con la versión de `master` (PR #426 de Backend_Authoriza). Compruébelo con:

```bash
PGPASSWORD='<DB_PASSWORD>' psql -h cyclonet-db.c29kws0qk0kv.us-east-1.rds.amazonaws.com -U cyclonet_admin -d AuthorizaDB -c \
  "SELECT (SELECT count(*) FROM application WHERE \"strName\"='Magenta') AS app,
          (SELECT count(*) FROM rol WHERE \"strName\"='tecnicoMagenta') AS rol,
          (SELECT count(*) FROM package WHERE name='MAGENTA COMISIONES') AS paquete,
          (SELECT count(*) FROM commission_schemes WHERE application='MAGENTA' AND \"packageId\" IS NOT NULL) AS esquema;"
```

Todo debe dar `1`.

## 2. Bases de datos en RDS

Desde el EC2, que sí llega a la RDS. Magenta no usa PostGIS.

```bash
PGPASSWORD='<DB_PASSWORD>' psql -h cyclonet-db.c29kws0qk0kv.us-east-1.rds.amazonaws.com -U cyclonet_admin -d postgres \
  -c 'CREATE DATABASE "MagentaDB";' -c 'CREATE DATABASE magenta_staging;'
```

`magenta_staging` es la base para desarrollo local, por el túnel SSH, igual que `shotra_staging`.

## 3. Código en el servidor

```bash
sudo mkdir -p /opt/cyclonet/Magenta && sudo chown ec2-user:ec2-user /opt/cyclonet/Magenta
cd /opt/cyclonet/Magenta && git clone -b master https://github.com/ti-cyclonet/Backend_Magenta.git
```

## 4. Variables y servicio en el compose del servidor

En `/opt/cyclonet/deploy/.env`, agregue (sin imprimir el archivo, porque tiene secretos):

```env
# --- MAGENTA ---
MAGENTA_DATABASE_URL=postgresql://cyclonet_admin:<DB_PASSWORD>@cyclonet-db.c29kws0qk0kv.us-east-1.rds.amazonaws.com:5432/MagentaDB?schema=public&sslmode=require
```

`AUTHORIZA_JWT_SECRET` e `INTERNAL_API_KEY` ya existen y se reutilizan.

En `/opt/cyclonet/deploy/docker-compose.prod.yml`, agregue el servicio junto a `shotra-api`:

```yaml
  magenta-api:
    build:
      context: ../Magenta/Backend_Magenta
      dockerfile: Dockerfile
    container_name: cyclonet-magenta-api
    environment:
      DATABASE_URL: ${MAGENTA_DATABASE_URL}
      PORT: 4300
      NODE_ENV: production
      # CORS lo responde nginx
      DISABLE_CORS: 'true'
      # JWT del ecosistema (misma clave que Authoriza; sin ella el backend no arranca)
      AUTHORIZA_JWT_SECRET: ${AUTHORIZA_JWT_SECRET}
      # Authoriza: esquemas de comisión y facturación (red interna de Docker)
      AUTHORIZA_API_URL: http://cyclonet-authoriza-api:3000
      INTERNAL_API_KEY: ${INTERNAL_API_KEY}
      SHOTRA_API_URL: http://cyclonet-shotra-api:4100
      MAGENTA_APP_URL: https://magenta.cyclonet.com.co
      # Fotos de evidencia y firmas (misma cuenta de Cloudinary que Shotra)
      CLOUDINARY_CLOUD_NAME: ${CLOUDINARY_CLOUD_NAME}
      CLOUDINARY_API_KEY: ${CLOUDINARY_API_KEY}
      CLOUDINARY_API_SECRET: ${CLOUDINARY_API_SECRET}
    ports:
      - "127.0.0.1:4300:4300"
    depends_on:
      - authoriza-api
    restart: unless-stopped
```

Valide con `docker-compose -f docker-compose.prod.yml config --services | grep magenta`.

## 5. nginx

El bloque `location /api/magenta/` ya está en la copia local `deploy/nginx/cyclonet.conf` (carpeta CycloNet). Llévelo al servidor con los pasos de `deploy/nginx/README.md`: backup, copia, `nginx -t` y recarga.

## 6. Primer despliegue, migración y seed

```bash
cd /opt/cyclonet/deploy
docker-compose -f docker-compose.prod.yml build magenta-api
docker-compose -f docker-compose.prod.yml up -d magenta-api
docker exec cyclonet-magenta-api npx prisma migrate deploy
docker exec cyclonet-magenta-api npx prisma db seed     # tipos de equipo + regla BASE de respaldo
curl -fsS http://127.0.0.1:4300/api/health
curl -fsS https://api.cyclonet.com.co/api/magenta/health
```

El `Dockerfile` copia `tsconfig.json` a la imagen, así que `prisma db seed` funciona dentro del contenedor (en Shotra hacía falta un truco).

## 7. Despliegue automático

1. Agregue el secreto `EC2_SSH_KEY` al repo, con la misma llave del EC2 que usan los otros backends. Desde su máquina:

   ```bash
   gh secret set EC2_SSH_KEY --repo ti-cyclonet/Backend_Magenta < ~/cyclonet-ec2-key.pem
   ```

2. Desde entonces, cada merge a `master` corre `.github/workflows/deploy.yml`: pull, build, `migrate deploy` y verificación de `/api/health`.

## Comprobación final

- `https://api.cyclonet.com.co/api/magenta/health` responde `{"status":"ok","service":"magenta",...}`.
- Sin token, cualquier otra ruta responde 401. Con un token de otra app, responde 403.

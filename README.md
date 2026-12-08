# App Tracking de Paquetes

Sistema web para registrar paquetes entre las sucursales de Almacén Pájaro Azul, agruparlos en envíos, confirmar su recepción y consultar su recorrido. Proyecto de graduación de Ingeniería en Informática (CEUTEC, 2026).

## Arquitectura

```mermaid
flowchart LR
  U["Navegador<br/>(usuario, supervisor, administrador)"] -->|HTTP · cookie de sesión HttpOnly| F["Frontend<br/>Angular 21 + PrimeNG<br/>JsBarcode"]
  F -->|"API REST /api/*<br/>JSON + CORS con credenciales"| B["Backend<br/>Node.js 22 + Express 5 + TypeScript"]
  B -->|"mssql · consultas parametrizadas"| D[("SQL Server 2022<br/>contenedor Docker")]
  B -. "bitácora JSON por solicitud" .-> L["Salida estándar"]
  D -. "BACKUP ... WITH CHECKSUM" .-> R["respaldos/*.bak<br/>+ huella SHA-256"]
```

| Capa | Responsabilidad |
|---|---|
| Frontend (`frontend/`) | Pantallas por rol, generación de guías PA/EN con código de barras, escaneo o ingreso manual para recepciones |
| Backend (`backend/`) | Autenticación (argon2 + JWT en cookie HttpOnly), autorización por rol, validación con Zod, reglas de negocio y transacciones |
| Base de datos (`baseDatos/scripts/`) | Tablas de usuarios, sucursales, paquetes (`Envios`), envíos (`Despachos`) y recepciones con su historial |

## Ejecución local

1. Definir la contraseña de SQL Server en el entorno (no se versiona): `export MSSQL_SA_PASSWORD='...'`.
2. Levantar SQL Server: `docker compose up -d` y esperar a que el contenedor esté `healthy`.
3. Ejecutar en orden los scripts de `baseDatos/scripts/`.
4. Backend: copiar `backend/.env.example` a `backend/.env`, completar los valores y ejecutar `npm ci && npm run admin:inicializar && npm run dev`. La cuenta inicial debe cambiar su contraseña temporal en el primer inicio de sesión.
5. Frontend: `cd frontend && npm ci && npm start` y abrir `http://localhost:4200`.

## Calidad y entrega continua

El flujo `.github/workflows/ci.yml` se ejecuta en cada push a `main` y en cada pull request:

- **Backend:** `npm ci`, compilación TypeScript, pruebas con Vitest y Supertest, auditoría de dependencias de producción.
- **Frontend:** `npm ci`, pruebas con Vitest, compilación de producción, auditoría de dependencias de producción.

Si cualquier paso falla, el check del pull request queda en rojo. Para que eso impida el merge, la rama `main` debe tener activada la regla de protección que exige los checks del flujo CI.

## Seguridad

| Mecanismo | Implementación |
|---|---|
| Contraseñas | Hash argon2; nunca se devuelven ni se registran |
| Sesión | JWT en cookie `sesionTracking` HttpOnly, `SameSite=Strict`, `Secure` en producción |
| Autorización | Middleware de sesión y validación de rol en el backend (`ROLES_Y_PERMISOS.md`) |
| CSRF | Las operaciones distintas de GET exigen el `Origin` del frontend autorizado |
| Inyección SQL | Consultas parametrizadas con `mssql` y validación de entrada con Zod |
| Fuerza bruta | Tras 5 intentos fallidos de una cuenta desde la misma dirección (o 50 desde una dirección) el inicio de sesión se bloquea 15 minutos (HTTP 429) |
| Cabeceras HTTP | Helmet: `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` |
| Secretos | Variables de entorno validadas al iniciar (`backend/src/configuracion/entorno.ts`); `.env` excluido del repositorio |

## API

Fuera de producción, la documentación OpenAPI 3.1 está en `http://localhost:3000/api/documentacion` y el JSON en `/api/documentacion/openapi.json`. Una prueba automatizada verifica que todas las rutas registradas estén documentadas.

## Operación

- **Salud:** `GET /api/salud` responde `200` si la API y la base de datos están disponibles, y `503` (`degradado`) si la base no responde.
- **Bitácora:** cada solicitud produce una línea JSON con fecha, nivel, método, ruta, estado, duración y usuario. No se registran cuerpos, cookies ni contraseñas. Los errores no controlados se registran con nivel `error`.
- **Respaldo:** `baseDatos/respaldo/respaldar.sh` crea un respaldo completo con `CHECKSUM`, lo verifica con `RESTORE VERIFYONLY` y lo copia a `respaldos/` con su huella SHA-256.
- **Prueba de restauración:** `baseDatos/respaldo/restaurar-prueba.sh` restaura el respaldo en `TrackingPaquetes_Restauracion`, ejecuta `DBCC CHECKDB` y compara las filas de cada tabla con la base original.

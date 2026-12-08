#!/usr/bin/env bash
# Crea un respaldo completo de la base de datos, verifica su integridad
# y guarda una copia fuera del contenedor, en la carpeta respaldos/ del repositorio.
#
# Variables de entorno:
#   MSSQL_SA_PASSWORD  contraseña del usuario sa (obligatoria; no se imprime)
#   CONTENEDOR_SQL     contenedor de SQL Server (por defecto apptracking-sqlserver)
#   SQL_BASE_DATOS     base de datos a respaldar (por defecto TrackingPaquetes)
set -euo pipefail
# En Git Bash (Windows) evita que las rutas del contenedor se conviertan en rutas de Windows.
export MSYS_NO_PATHCONV=1
ruta_local() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else echo "$1"; fi; }

: "${MSSQL_SA_PASSWORD:?Define MSSQL_SA_PASSWORD en el entorno}"
CONTENEDOR="${CONTENEDOR_SQL:-apptracking-sqlserver}"
BASE="${SQL_BASE_DATOS:-TrackingPaquetes}"
CARPETA_CONTENEDOR="/var/opt/mssql/backup"
CARPETA_LOCAL="$(cd "$(dirname "$0")/../.." && pwd)/respaldos"
FECHA="$(date +%Y%m%d_%H%M%S)"
ARCHIVO="${BASE}_${FECHA}.bak"

sqlcmd() {
  # La contraseña se entrega por variable de entorno para que no aparezca en la lista de procesos.
  docker exec -i -e SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" "$CONTENEDOR" \
    /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b "$@"
}

docker exec "$CONTENEDOR" mkdir -p "$CARPETA_CONTENEDOR"

echo "[1/3] Respaldando ${BASE}..."
sqlcmd -Q "BACKUP DATABASE [${BASE}] TO DISK = N'${CARPETA_CONTENEDOR}/${ARCHIVO}' WITH CHECKSUM, INIT, NAME = N'Respaldo completo ${BASE} ${FECHA}'"

echo "[2/3] Verificando el respaldo..."
sqlcmd -Q "RESTORE VERIFYONLY FROM DISK = N'${CARPETA_CONTENEDOR}/${ARCHIVO}' WITH CHECKSUM"

echo "[3/3] Copiando el respaldo fuera del contenedor..."
mkdir -p "$CARPETA_LOCAL"
docker cp "${CONTENEDOR}:${CARPETA_CONTENEDOR}/${ARCHIVO}" "$(ruta_local "${CARPETA_LOCAL}/${ARCHIVO}")"
sha256sum "${CARPETA_LOCAL}/${ARCHIVO}" > "${CARPETA_LOCAL}/${ARCHIVO}.sha256"

echo "Respaldo verificado: respaldos/${ARCHIVO}"
echo "Huella SHA-256: $(cut -d' ' -f1 "${CARPETA_LOCAL}/${ARCHIVO}.sha256")"

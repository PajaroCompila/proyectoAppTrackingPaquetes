#!/usr/bin/env bash
# Prueba de restauración: restaura el respaldo más reciente (o el indicado)
# en TrackingPaquetes_Restauracion, ejecuta DBCC CHECKDB y compara las filas
# de cada tabla con la base original. La base original no se modifica.
#
# Uso: baseDatos/respaldo/restaurar-prueba.sh [archivo.bak]
set -euo pipefail
# En Git Bash (Windows) evita que las rutas del contenedor se conviertan en rutas de Windows.
export MSYS_NO_PATHCONV=1

: "${MSSQL_SA_PASSWORD:?Define MSSQL_SA_PASSWORD en el entorno}"
CONTENEDOR="${CONTENEDOR_SQL:-apptracking-sqlserver}"
BASE="${SQL_BASE_DATOS:-TrackingPaquetes}"
RESTAURADA="${BASE}_Restauracion"
CARPETA_CONTENEDOR="/var/opt/mssql/backup"
DIRECTORIO="$(cd "$(dirname "$0")" && pwd)"

if [[ $# -ge 1 ]]; then
  ARCHIVO="$(basename "$1")"
else
  ARCHIVO="$(docker exec "$CONTENEDOR" sh -c "ls -1t ${CARPETA_CONTENEDOR}/${BASE}_*.bak 2>/dev/null | head -n 1 | xargs -r basename")"
fi
[[ -n "$ARCHIVO" ]] || { echo "No se encontró ningún respaldo de ${BASE}." >&2; exit 1; }

echo "Respaldo a restaurar: ${ARCHIVO}"
docker exec -i -e SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" "$CONTENEDOR" \
  /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -d "$BASE" -W -s " | " \
  -v ARCHIVO="${CARPETA_CONTENEDOR}/${ARCHIVO}" BASE_ORIGINAL="$BASE" BASE_RESTAURADA="$RESTAURADA" \
  -i /dev/stdin < "${DIRECTORIO}/restaurar-prueba.sql"

echo "Restauración verificada en ${RESTAURADA}."

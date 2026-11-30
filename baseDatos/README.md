# Base de datos

Scripts para SQL Server 2022. Ejecutarlos en orden numérico sobre una base vacía:

| Orden | Script | Contenido |
|---|---|---|
| 1 | 001_crear_base_datos.sql | Base `TrackingPaquetes` |
| 2 | 002_crear_usuarios.sql | Usuarios y roles |
| 3 | 003_crear_sucursales.sql | Sucursales |
| 4 | 004_crear_envios.sql | Paquetes (`dbo.Envios`) |
| 5 | 005_crear_recepciones.sql | Recepciones de paquetes |
| 6 | 006_asignar_sucursal_usuarios.sql | Sucursal de cada usuario |
| 7 | 008_catalogo_departamentos_ciudades.sql | Departamentos y ciudades de Honduras |
| 8 | 009_crear_despachos.sql | Envíos contenedores (`dbo.Despachos`) |
| 9 | 010_separar_paquetes_envios.sql | Separación paquete/envío |
| 10 | 011_quitar_placa_envios.sql | Placa opcional e histórica |
| 11 | 012_posesion_paquetes.sql | Persona en posesión |
| 12 | 013_guias_recepciones_envios.sql | Guías de envío y recepciones por envío |
| 13 | 014_trazabilidad_seguridad.sql | Orden de eventos, anulaciones, auditoría, versión de sesión y último administrador |

No existe un script 007: la numeración salta de 006 a 008 y no falta ningún paso.

Los scripts 013 y 014 crean índices filtrados y columnas calculadas, por lo que
fijan `SET QUOTED_IDENTIFIER ON` y `SET ANSI_NULLS ON` al inicio. Al usar
`sqlcmd`, ejecutar cada archivo con `-i` y con la opción `-I` para que la
conexión también los active:

```sh
sqlcmd -S servidor -d TrackingPaquetes -I -i baseDatos/scripts/014_trazabilidad_seguridad.sql
```

El script 014 es idempotente: puede ejecutarse más de una vez y solo
inicializa `ordenEvento` de los registros existentes la primera vez.
No elimina datos; la relación `RecepcionesEnvio → Envios` pasa a
`ON DELETE NO ACTION` para que el historial de un paquete no se borre en cascada.

Antes de aplicarlo en una base con datos reales, hacer una copia de seguridad y
probarlo sobre una restauración de esa copia.

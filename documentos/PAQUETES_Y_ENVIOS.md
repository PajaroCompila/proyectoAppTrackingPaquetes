# Paquetes y envios

Un paquete es el contenido que una persona quiere mandar: facturas, cajas,
documentos u otros objetos. Lo registra el usuario autenticado y queda asociado
a ese usuario. No tiene origen ni destino propios.

Un envio contiene uno o varios paquetes. El usuario selecciona sus paquetes;
el supervisor tambien puede seleccionar los de usuarios normales y el
administrador puede seleccionar cualquier paquete pendiente, conforme a
ROLES_Y_PERMISOS.md. Cada paquete conserva su creador original. El origen es
la sucursal del usuario; el destino se selecciona al registrar el envio.
No se solicita placa ni nombre de conductor. Los paquetes registrados quedan disponibles
inmediatamente, sin recibirlos previamente en origen.

Solo el creador puede editar o eliminar un paquete pendiente. La eliminacion
fisica solo se permite mientras el paquete no tenga recepciones, envios ni
anulacion; con historial responde 409 y debe anularse. La anulacion es logica:
registra motivo, usuario y fecha en dbo.AnulacionesPaquete y deja el paquete
en estado cancelado. Puede anularlo su creador mientras lo tiene en posesion,
un supervisor (paquetes de usuarios operativos o propios) o un administrador,
y nunca mientras forma parte de un envio activo. Al incluirlo en
un envio pasa a en_transito y deja de estar disponible para otro envio.
Cada paquete tiene una persona en posesion: inicialmente su creador, y al
registrar el envio, el usuario que lo despacha. Cada recepcion transfiere la
posesion a la cuenta autenticada que recibe, conservando el historial de
personas y fechas. No se permite registrar dos recepciones consecutivas de
un paquete por su poseedor actual.

Las recepciones en sucursales intermedias mantienen el paquete en transito.
La recepcion final solo la registra un supervisor o administrador de la
sucursal de destino del envio y marca el paquete recibido. Cuando la recibe un
usuario operativo de esa sucursal (por ejemplo, un bodeguero), se registra como
traspaso de custodia: cambia la posesion, el paquete sigue en transito y el envio
continua abierto. El envio se cierra cuando todos sus paquetes tienen recepcion
final. Mientras el envio esta abierto, sus paquetes no pueden incluirse en otro
envio. Las entregas de un paquete registrado antes de cargarlo en un envio
(por ejemplo, de Bodega a Traslados) se registran como custodia previa al envio. Si hay paquetes en
manos de diferentes personas, el envio muestra todos los poseedores actuales.
Los lotes se registran completos o se revierten completos ante un error.
El historial por guia (GET /api/envios/guia/{guia}/historial) lista, en el
orden en que ocurrieron, el registro, la asignacion a envios, los traspasos de
custodia, las recepciones en transito, la recepcion final y la anulacion, con
responsable, rol, sucursal y ruta. El orden lo fija la secuencia
dbo.SecuenciaMovimientos (columna ordenEvento), no solo la fecha.
La ruta mostrada en seguimiento
proviene del envio contenedor; un paquete pendiente muestra Sin envio.

## Compatibilidad con el esquema anterior

Los nombres internos dbo.Envios y /api/envios siguen identificando los paquetes.
dbo.Despachos y /api/despachos identifican sus envios contenedores.
dbo.DespachoPaquetes relaciona ambas entidades. Esta nomenclatura se conserva
para mantener los identificadores y las relaciones existentes.

Aplicar baseDatos/scripts/010_separar_paquetes_envios.sql despues de los scripts
anteriores. Las antiguas columnas de ruta de dbo.Envios se conservan, admitiendo
NULL, exclusivamente como datos historicos. El registro de paquetes no las
escribe y las consultas operativas no las utilizan. La migracion adapta los
paquetes en transito sin envio, procedentes de la antigua recepcion en origen,
al estado registrado, sin eliminar sus recepciones anteriores.

Aplicar tambien 011_quitar_placa_envios.sql. La columna anterior de placa admite
NULL y conserva sus valores historicos, pero no se usa en el registro ni en la API.

Aplicar 013_guias_recepciones_envios.sql y 014_trazabilidad_seguridad.sql
(orden de eventos, anulaciones, auditoria administrativa, version de sesion y
proteccion del ultimo administrador). Ver baseDatos/README.md.

Aplicar 012_posesion_paquetes.sql para dejar de exigir conductor y agregar
usuarioEnPosesionId. La migracion recupera la posesion desde las recepciones
y despachos existentes y conserva los nombres de conductor historicos.

## Verificacion

Con SQL Server, backend y frontend activos, ejecutar desde backend:

```sh
npm run test:operaciones
```

La prueba usa Edge en modo headless y sesiones temporales de usuarios activos
en tres sucursales. Registra facturas y una caja sin ruta, las incluye en un
envio y comprueba propiedad, rutas invalidas, duplicados, recepcion parcial y
cierre final. Tambien verifica traspasos intermedios, varias personas en
posesion y la reversion de lotes invalidos. Elimina sus registros temporales al terminar. Las capturas se
guardan en la carpeta tracking-verificacion del directorio temporal del sistema.

Para comprobar tambien acceso, usuarios, sucursales y navegacion:

```sh
npm run test:aplicacion
```

Esta verificacion incluye inicio de sesion real desde el navegador, creacion y
edicion de sucursales, creacion de cuentas, cambio de sucursal sin cerrar sesion,
seleccion de paquetes segun el rol, persistencia del envio al recargar,
recepcion por lote, bloqueo de cuentas inactivas y cierre de sesion. Usa datos
temporales y elimina exclusivamente los registros que crea.

Las solicitudes autenticadas consultan la cuenta actual en la base de datos;
el rol y la sucursal guardados en un token anterior no deciden los permisos ni
el origen de un nuevo envio.

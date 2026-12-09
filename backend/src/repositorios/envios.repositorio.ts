import sql from 'mssql';
import type { RecepcionDespacho } from '../modelos/despacho.js';
import type { Configuracion } from '../configuracion/entorno.js';
import { obtenerConexion } from '../baseDatos/conexion.js';
import type { ActualizacionEnvio, DatosEnvio, Envio, PaqueteConSeguimiento, EnvioRecibido, SeguimientoEnvio, DatosRecepcion, RecepcionEnvio, MovimientoPaquete } from '../modelos/envio.js';
import type { IdentidadAutenticada } from '../modelos/usuario.js';
import { ErrorAplicacion } from '../utilidades/errorAplicacion.js';

const columnasPosesion = `e.usuarioEnPosesionId,
  (SELECT CONCAT(actual.nombres,' ',actual.apellidos,' (',actual.nombreUsuario,')')
   FROM dbo.Usuarios actual WHERE actual.usuarioId=e.usuarioEnPosesionId) enPosesion`;
export const columnasPaquete = `e.envioId, e.numeroGuia, e.usuarioQueRegistraId, u.nombreUsuario,
  e.nombreRemitente, e.telefonoRemitente, e.nombreDestinatario, e.telefonoDestinatario,
  e.descripcion, e.cantidadPaquetes, e.estadoActual, e.fechaCreacion, ${columnasPosesion}`;
const tablaPaquetes = 'dbo.Envios e JOIN dbo.Usuarios u ON u.usuarioId=e.usuarioQueRegistraId';
// La ruta pertenece al envio contenedor; un paquete pendiente no tiene ruta.
const ruta = `OUTER APPLY (
  SELECT TOP (1) origen.nombre puntoOrigen, destino.nombre puntoDestino
  FROM dbo.DespachoPaquetes dp JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
  JOIN dbo.Sucursales origen ON origen.sucursalId=d.puntoOrigenId
  JOIN dbo.Sucursales destino ON destino.sucursalId=d.puntoDestinoId
  WHERE dp.envioId=e.envioId ORDER BY d.fechaSalida DESC, d.despachoId DESC
) ruta`;
const columnasSeguimiento = `${columnasPaquete}, ruta.puntoOrigen, ruta.puntoDestino`;

export interface RepositorioEnvios {
  listar(identidad: IdentidadAutenticada): Promise<PaqueteConSeguimiento[]>;
  listarDisponiblesParaRecepcion(usuarioId: number): Promise<PaqueteConSeguimiento[]>;
  listarRecibidos(usuarioId: number): Promise<EnvioRecibido[]>;
  crear(numeroGuia: string, usuarioId: number, datos: DatosEnvio): Promise<Envio>;
  actualizar(envioId: number, identidad: IdentidadAutenticada, datos: ActualizacionEnvio): Promise<Envio | null>;
  eliminar(envioId: number, identidad: IdentidadAutenticada): Promise<boolean>;
  buscarPorGuia(numeroGuia: string, buscarPorTerminacion: boolean): Promise<SeguimientoEnvio | null>;
  anular(envioId: number, identidad: IdentidadAutenticada, motivo: string): Promise<Envio>;
  listarMovimientos(envioId: number): Promise<MovimientoPaquete[]>;
  listarRecepciones(identidad: IdentidadAutenticada): Promise<RecepcionEnvio[]>;
  usuariosActivos(identidad: IdentidadAutenticada): Promise<{usuarioId:number; nombreUsuario:string}[]>;
  registrarRecepcion(datos: DatosRecepcion): Promise<RecepcionEnvio | null>;
  registrarRecepciones(envioIds: number[], usuarioRecibeId: number): Promise<RecepcionEnvio[] | null>;
  listarRecepcionesDespachos(identidad: IdentidadAutenticada): Promise<RecepcionDespacho[]>;
  registrarRecepcionesDespachos(despachoIds: number[], usuarioRecibeId: number): Promise<RecepcionDespacho[] | null>;
}

function campos(solicitud: sql.Request, datos: DatosEnvio) {
  return solicitud
    .input('nombreRemitente', sql.NVarChar(120), datos.nombreRemitente)
    .input('telefonoRemitente', sql.VarChar(30), datos.telefonoRemitente)
    .input('nombreDestinatario', sql.NVarChar(120), datos.nombreDestinatario)
    .input('telefonoDestinatario', sql.VarChar(30), datos.telefonoDestinatario)
    .input('descripcion', sql.NVarChar(250), datos.descripcion)
    .input('cantidadPaquetes', sql.Int, datos.cantidadPaquetes);
}

export class RepositorioEnviosSql implements RepositorioEnvios {
  constructor(private readonly configuracion: Configuracion) {}

  async listar(identidad: IdentidadAutenticada): Promise<PaqueteConSeguimiento[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, identidad.usuarioId)
      .query<PaqueteConSeguimiento>(`SELECT ${columnasSeguimiento} FROM ${tablaPaquetes} ${ruta}
        ${identidad.rol === 'administrador' ? '' : 'WHERE e.usuarioQueRegistraId=@usuarioId OR e.usuarioEnPosesionId=@usuarioId'}
        ORDER BY e.fechaCreacion DESC, e.envioId DESC`)).recordset;
  }

  async crear(numeroGuia: string, usuarioId: number, datos: DatosEnvio): Promise<Envio> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await campos(conexion.request(), datos)
      .input('numeroGuia', sql.VarChar(20), numeroGuia).input('usuarioId', sql.Int, usuarioId)
      .query<Envio>(`INSERT dbo.Envios (numeroGuia, usuarioQueRegistraId, usuarioEnPosesionId, nombreRemitente,
        telefonoRemitente, nombreDestinatario, telefonoDestinatario, descripcion, cantidadPaquetes)
        VALUES (@numeroGuia,@usuarioId,@usuarioId,@nombreRemitente,@telefonoRemitente,@nombreDestinatario,
          @telefonoDestinatario,@descripcion,@cantidadPaquetes);
        SELECT ${columnasPaquete} FROM ${tablaPaquetes} WHERE e.envioId=SCOPE_IDENTITY()`);
    return resultado.recordset[0]!;
  }

  async listarDisponiblesParaRecepcion(usuarioId: number): Promise<PaqueteConSeguimiento[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, usuarioId)
      .query<PaqueteConSeguimiento>(`SELECT ${columnasSeguimiento} FROM ${tablaPaquetes} ${ruta}
        WHERE e.usuarioEnPosesionId<>@usuarioId
          AND EXISTS (SELECT 1 FROM dbo.Usuarios receptor WHERE receptor.usuarioId=@usuarioId AND receptor.activo=1)
          AND (
            e.estadoActual='registrado'
            OR (e.estadoActual='en_transito' AND EXISTS (
              SELECT 1 FROM dbo.DespachoPaquetes dp JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
              WHERE dp.envioId=e.envioId AND d.estado='despachado'
            ))
          ) ORDER BY e.fechaCreacion DESC`)).recordset;
  }

  async listarRecibidos(usuarioId: number): Promise<EnvioRecibido[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, usuarioId).query<EnvioRecibido>(`
      SELECT ${columnasSeguimiento}, r.recepcionId, r.fechaRecepcion, r.entregaFinal FROM ${tablaPaquetes}
      JOIN dbo.RecepcionesEnvio r ON r.envioId=e.envioId ${ruta}
      WHERE r.usuarioRecibeId=@usuarioId ORDER BY r.fechaRecepcion DESC`)).recordset;
  }

  async buscarPorGuia(numeroGuia: string, buscarPorTerminacion: boolean): Promise<SeguimientoEnvio | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input('numeroGuia', sql.VarChar(20), numeroGuia)
      .input('terminacion', sql.VarChar(21), `%${numeroGuia}`).query<SeguimientoEnvio>(`
        SELECT TOP (1) e.envioId, e.numeroGuia, ruta.puntoOrigen, ruta.puntoDestino,
          e.descripcion,e.cantidadPaquetes,e.estadoActual,e.fechaCreacion, ${columnasPosesion}
        FROM ${tablaPaquetes} ${ruta}
        WHERE ${buscarPorTerminacion ? 'e.numeroGuia LIKE @terminacion' : 'e.numeroGuia=@numeroGuia'}
        ORDER BY e.fechaCreacion DESC, e.envioId DESC`);
    return resultado.recordset[0] ?? null;
  }

  async actualizar(envioId: number, identidad: IdentidadAutenticada, datos: ActualizacionEnvio): Promise<Envio | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await campos(conexion.request(), datos).input('envioId', sql.Int, envioId)
      .input('usuarioId', sql.Int, identidad.usuarioId).query<Envio>(`
      UPDATE dbo.Envios SET nombreRemitente=@nombreRemitente, telefonoRemitente=@telefonoRemitente,
        nombreDestinatario=@nombreDestinatario, telefonoDestinatario=@telefonoDestinatario,
        descripcion=@descripcion, cantidadPaquetes=@cantidadPaquetes
      WHERE envioId=@envioId AND usuarioQueRegistraId=@usuarioId AND estadoActual='registrado'
        AND NOT EXISTS (SELECT 1 FROM dbo.DespachoPaquetes dp WHERE dp.envioId=@envioId);
      IF @@ROWCOUNT > 0 SELECT ${columnasPaquete} FROM ${tablaPaquetes} WHERE e.envioId=@envioId;`);
    if (!resultado.recordset?.[0]) throw new ErrorAplicacion(409, 'PAQUETE_NO_EDITABLE', 'Solo puedes editar tus paquetes pendientes de envio');
    return resultado.recordset[0];
  }

  async eliminar(envioId: number, identidad: IdentidadAutenticada): Promise<boolean> {
    const conexion = await obtenerConexion(this.configuracion);
    // Solo se elimina fisicamente un paquete sin movimientos; con historial debe anularse.
    const resultado = await conexion.request().input('envioId', sql.Int, envioId)
      .input('usuarioId', sql.Int, identidad.usuarioId).query<{ resultado: string }>(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @resultado VARCHAR(30) = 'NO_EXISTE';
        IF EXISTS (SELECT 1 FROM dbo.Envios WITH (UPDLOCK, HOLDLOCK) WHERE envioId=@envioId)
        BEGIN
          IF EXISTS (SELECT 1 FROM dbo.RecepcionesEnvio WHERE envioId=@envioId)
            OR EXISTS (SELECT 1 FROM dbo.DespachoPaquetes WHERE envioId=@envioId)
            OR EXISTS (SELECT 1 FROM dbo.AnulacionesPaquete WHERE envioId=@envioId)
            SET @resultado = 'CON_HISTORIAL';
          ELSE IF EXISTS (SELECT 1 FROM dbo.Envios WHERE envioId=@envioId AND usuarioQueRegistraId=@usuarioId
            AND usuarioEnPosesionId=@usuarioId AND estadoActual='registrado')
          BEGIN
            DELETE dbo.Envios WHERE envioId=@envioId;
            SET @resultado = 'ELIMINADO';
          END
          ELSE SET @resultado = 'NO_PERMITIDO';
        END;
        COMMIT;
        SELECT @resultado resultado;`);
    const estado = resultado.recordset[0]?.resultado;
    if (estado === 'NO_EXISTE') return false;
    if (estado === 'CON_HISTORIAL') throw new ErrorAplicacion(409, 'PAQUETE_CON_HISTORIAL', 'El paquete ya tiene movimientos registrados; no se puede eliminar, solo anular');
    if (estado !== 'ELIMINADO') throw new ErrorAplicacion(409, 'PAQUETE_NO_EDITABLE', 'Solo puedes eliminar tus paquetes pendientes de envio');
    return true;
  }

  async anular(envioId: number, identidad: IdentidadAutenticada, motivo: string): Promise<Envio> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input('envioId', sql.Int, envioId)
      .input('usuarioId', sql.Int, identidad.usuarioId).input('rol', sql.VarChar(20), identidad.rol)
      .input('motivo', sql.NVarChar(250), motivo).query<Envio & { resultado: string }>(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @estado VARCHAR(20), @creadorId INT, @poseedorId INT, @rolCreador VARCHAR(20), @resultado VARCHAR(30);
        SELECT @estado=e.estadoActual, @creadorId=e.usuarioQueRegistraId, @poseedorId=e.usuarioEnPosesionId, @rolCreador=u.rol
        FROM dbo.Envios e WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Usuarios u ON u.usuarioId=e.usuarioQueRegistraId
        WHERE e.envioId=@envioId;
        IF @estado IS NULL SET @resultado='NO_EXISTE';
        ELSE IF @estado NOT IN ('registrado','en_transito') SET @resultado='ESTADO_NO_ANULABLE';
        ELSE IF EXISTS (SELECT 1 FROM dbo.DespachoPaquetes dp JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
          WHERE dp.envioId=@envioId AND d.estado='despachado') SET @resultado='EN_ENVIO_ACTIVO';
        ELSE IF NOT (@rol='administrador' OR (@creadorId=@usuarioId AND @poseedorId=@usuarioId)
          OR (@rol='supervisor' AND (@rolCreador='usuario' OR @creadorId=@usuarioId))) SET @resultado='NO_PERMITIDO';
        ELSE
        BEGIN
          INSERT dbo.AnulacionesPaquete(envioId, usuarioAnulaId, estadoAnterior, motivo) VALUES(@envioId, @usuarioId, @estado, @motivo);
          UPDATE dbo.Envios SET estadoActual='cancelado' WHERE envioId=@envioId;
          SET @resultado='ANULADO';
        END;
        IF @resultado='ANULADO' COMMIT; ELSE ROLLBACK;
        IF @resultado='ANULADO' SELECT ${columnasPaquete}, @resultado resultado FROM ${tablaPaquetes} WHERE e.envioId=@envioId;
        ELSE SELECT @resultado resultado;`);
    const fila = resultado.recordset[0];
    switch (fila?.resultado) {
      case 'ANULADO': { const { resultado: _resultado, ...paquete } = fila; return paquete; }
      case 'NO_EXISTE': throw new ErrorAplicacion(404, 'ENVIO_NO_ENCONTRADO', 'El paquete no existe');
      case 'EN_ENVIO_ACTIVO': throw new ErrorAplicacion(409, 'PAQUETE_EN_ENVIO', 'No se puede anular un paquete que forma parte de un envio activo');
      case 'ESTADO_NO_ANULABLE': throw new ErrorAplicacion(409, 'PAQUETE_NO_ANULABLE', 'Solo se pueden anular paquetes registrados o en transito sin envio activo');
      default: throw new ErrorAplicacion(403, 'ACCESO_DENEGADO', 'No tienes permiso para anular este paquete');
    }
  }

  async listarMovimientos(envioId: number): Promise<MovimientoPaquete[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('envioId', sql.Int, envioId).query<MovimientoPaquete>(`
      SELECT m.ordenEvento, m.tipo, m.fecha, m.usuarioId, CONCAT(u.nombres,' ',u.apellidos,' (',u.nombreUsuario,')') responsable,
        u.rol rolResponsable, s.nombre sucursalResponsable, m.guiaEnvio, m.puntoOrigen, m.puntoDestino, m.detalle
      FROM (
        SELECT e.ordenEvento, 'registro' tipo, e.fechaCreacion fecha, e.usuarioQueRegistraId usuarioId,
          CAST(NULL AS VARCHAR(24)) guiaEnvio, CAST(NULL AS NVARCHAR(100)) puntoOrigen, CAST(NULL AS NVARCHAR(100)) puntoDestino, CAST(NULL AS NVARCHAR(250)) detalle
        FROM dbo.Envios e WHERE e.envioId=@envioId
        UNION ALL
        SELECT d.ordenEvento, 'envio', d.fechaSalida, d.usuarioDespachaId, d.numeroGuia, o.nombre, dest.nombre, NULL
        FROM dbo.DespachoPaquetes dp JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
        JOIN dbo.Sucursales o ON o.sucursalId=d.puntoOrigenId JOIN dbo.Sucursales dest ON dest.sucursalId=d.puntoDestinoId
        WHERE dp.envioId=@envioId
        UNION ALL
        SELECT r.ordenEvento,
          CASE WHEN r.entregaFinal=1 THEN 'entrega_final'
            WHEN d.despachoId IS NOT NULL THEN 'recepcion_en_transito' ELSE 'custodia_previa_envio' END,
          r.fechaRecepcion, r.usuarioRecibeId, d.numeroGuia, o.nombre, dest.nombre, NULL
        FROM dbo.RecepcionesEnvio r
        OUTER APPLY (SELECT TOP (1) previo.despachoId, previo.numeroGuia, previo.puntoOrigenId, previo.puntoDestinoId
          FROM dbo.DespachoPaquetes detalle JOIN dbo.Despachos previo ON previo.despachoId=detalle.despachoId
          WHERE detalle.envioId=r.envioId AND previo.ordenEvento<r.ordenEvento ORDER BY previo.ordenEvento DESC) d
        LEFT JOIN dbo.Sucursales o ON o.sucursalId=d.puntoOrigenId LEFT JOIN dbo.Sucursales dest ON dest.sucursalId=d.puntoDestinoId
        WHERE r.envioId=@envioId
        UNION ALL
        SELECT a.ordenEvento, 'anulacion', a.fechaAnulacion, a.usuarioAnulaId, NULL, NULL, NULL, a.motivo
        FROM dbo.AnulacionesPaquete a WHERE a.envioId=@envioId
      ) m JOIN dbo.Usuarios u ON u.usuarioId=m.usuarioId JOIN dbo.Sucursales s ON s.sucursalId=u.sucursalId
      ORDER BY m.ordenEvento`)).recordset;
  }

  async listarRecepciones(identidad: IdentidadAutenticada) {
    const c = await obtenerConexion(this.configuracion);
    // Alcance segun ROLES_Y_PERMISOS.md: usuario, sus gestiones; supervisor, ademas las de usuarios normales.
    return (await c.request().input('usuarioId', sql.Int, identidad.usuarioId).input('rol', sql.VarChar(20), identidad.rol)
      .query<RecepcionEnvio>(`SELECT r.recepcionId,r.envioId,e.numeroGuia,
      r.usuarioRecibeId,u.nombreUsuario,r.entregaFinal,r.fechaRecepcion FROM dbo.RecepcionesEnvio r
      JOIN dbo.Envios e ON e.envioId=r.envioId JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId
      JOIN dbo.Usuarios creador ON creador.usuarioId=e.usuarioQueRegistraId
      WHERE @rol='administrador' OR r.usuarioRecibeId=@usuarioId OR e.usuarioQueRegistraId=@usuarioId
        OR (@rol='supervisor' AND (u.rol='usuario' OR creador.rol='usuario'))
      ORDER BY r.fechaRecepcion DESC, r.recepcionId DESC`)).recordset;
  }

  async usuariosActivos(identidad: IdentidadAutenticada) {
    if (identidad.rol === 'usuario') throw new ErrorAplicacion(403, 'ACCESO_DENEGADO', 'No tienes permiso para consultar usuarios');
    const c = await obtenerConexion(this.configuracion);
    return (await c.request().input('usuarioId', sql.Int, identidad.usuarioId).input('rol', sql.VarChar(20), identidad.rol)
      .query<{usuarioId:number;nombreUsuario:string}>(`SELECT usuarioId,nombreUsuario FROM dbo.Usuarios
        WHERE activo=1 AND (@rol='administrador' OR rol='usuario' OR usuarioId=@usuarioId) ORDER BY nombreUsuario`)).recordset;
  }

  private async recibirPaquete(transaccion: sql.Transaction, envioId: number, usuarioRecibeId: number, recepcionDespachoId: number | null = null): Promise<RecepcionEnvio | null> {
    const resultado = await new sql.Request(transaccion)
      .input('recepcionDespachoId', sql.Int, recepcionDespachoId)
      .input('envioId', sql.Int, envioId).input('usuarioRecibeId', sql.Int, usuarioRecibeId)
      .query<RecepcionEnvio>(`
        DECLARE @despachoId INT, @entregaFinal BIT=0, @estadoActual VARCHAR(20);
        SELECT @estadoActual=e.estadoActual
        FROM dbo.Envios e WITH (UPDLOCK,HOLDLOCK)
        JOIN dbo.Usuarios receptor ON receptor.usuarioId=@usuarioRecibeId AND receptor.activo=1
        WHERE e.envioId=@envioId AND e.usuarioEnPosesionId<>@usuarioRecibeId;
        SELECT @despachoId=d.despachoId,
          @entregaFinal=CASE WHEN d.puntoDestinoId=receptor.sucursalId AND receptor.rol IN ('supervisor','administrador') THEN 1 ELSE 0 END
        FROM dbo.Despachos d WITH (UPDLOCK,HOLDLOCK)
        JOIN dbo.DespachoPaquetes dp ON dp.despachoId=d.despachoId
        JOIN dbo.Usuarios receptor ON receptor.usuarioId=@usuarioRecibeId AND receptor.activo=1
        WHERE dp.envioId=@envioId AND d.estado='despachado';
        IF @estadoActual='registrado' OR (@estadoActual='en_transito' AND @despachoId IS NOT NULL) BEGIN
          INSERT dbo.RecepcionesEnvio(envioId,usuarioRecibeId,entregaFinal,recepcionDespachoId)
          VALUES(@envioId,@usuarioRecibeId,@entregaFinal,@recepcionDespachoId);
          DECLARE @recepcionId INT=SCOPE_IDENTITY();
          UPDATE dbo.Envios SET usuarioEnPosesionId=@usuarioRecibeId,
            estadoActual=CASE WHEN @estadoActual='registrado' THEN 'registrado'
              WHEN @entregaFinal=1 THEN 'recibido' ELSE 'en_transito' END
          WHERE envioId=@envioId;
          UPDATE dbo.Despachos SET estado='recibido',fechaRecepcion=SYSUTCDATETIME()
          WHERE @despachoId IS NOT NULL AND despachoId=@despachoId AND NOT EXISTS (
            SELECT 1 FROM dbo.DespachoPaquetes dp JOIN dbo.Envios e ON e.envioId=dp.envioId
            WHERE dp.despachoId=@despachoId AND e.estadoActual<>'recibido'
          );
          SELECT r.recepcionId,r.envioId,e.numeroGuia,r.usuarioRecibeId,u.nombreUsuario,r.entregaFinal,r.fechaRecepcion
          FROM dbo.RecepcionesEnvio r JOIN dbo.Envios e ON e.envioId=r.envioId
          JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId WHERE r.recepcionId=@recepcionId;
        END`);
    return resultado.recordset?.[0] ?? null;

  }

  async listarRecepcionesDespachos(identidad: IdentidadAutenticada): Promise<RecepcionDespacho[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, identidad.usuarioId).input('rol', sql.VarChar(20), identidad.rol)
      .query<RecepcionDespacho>(`
      SELECT r.recepcionId,r.despachoId,d.numeroGuia,r.usuarioRecibeId,u.nombreUsuario,
        r.entregaFinal,r.cantidadPaquetes,r.fechaRecepcion FROM dbo.RecepcionesDespacho r
      JOIN dbo.Despachos d ON d.despachoId=r.despachoId JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId
      JOIN dbo.Usuarios despachador ON despachador.usuarioId=d.usuarioDespachaId
      WHERE @rol='administrador' OR r.usuarioRecibeId=@usuarioId OR d.usuarioDespachaId=@usuarioId
        OR (@rol='supervisor' AND (u.rol='usuario' OR despachador.rol='usuario'))
      ORDER BY r.fechaRecepcion DESC,r.recepcionId DESC`)).recordset;
  }

  async registrarRecepcionesDespachos(despachoIds: number[], usuarioRecibeId: number): Promise<RecepcionDespacho[] | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const transaccion = new sql.Transaction(conexion);
    await transaccion.begin();
    let confirmado = false;
    try {
      const recepciones: RecepcionDespacho[] = [];
      for (const despachoId of [...new Set(despachoIds)].sort((a,b) => a-b)) {
        const solicitud = new sql.Request(transaccion).input('despachoId', sql.Int, despachoId)
          .input('usuarioRecibeId', sql.Int, usuarioRecibeId);
        const despacho = (await solicitud.query<{entregaFinal: boolean}>(`
          SELECT CAST(CASE WHEN d.puntoDestinoId=u.sucursalId AND u.rol IN ('supervisor','administrador') THEN 1 ELSE 0 END AS BIT) entregaFinal
          FROM dbo.Despachos d WITH (UPDLOCK,HOLDLOCK)
          JOIN dbo.Usuarios u ON u.usuarioId=@usuarioRecibeId AND u.activo=1
          WHERE d.despachoId=@despachoId AND d.estado='despachado'`)).recordset[0];
        if (!despacho) { await transaccion.rollback(); return null; }
        const paquetes = (await solicitud.query<{envioId:number;cantidadPaquetes:number}>(`
          SELECT e.envioId,e.cantidadPaquetes FROM dbo.Envios e WITH (UPDLOCK,HOLDLOCK)
          JOIN dbo.DespachoPaquetes dp ON dp.envioId=e.envioId
          WHERE dp.despachoId=@despachoId AND e.estadoActual='en_transito' AND e.usuarioEnPosesionId<>@usuarioRecibeId
          ORDER BY e.envioId`)).recordset;
        if (!paquetes.length) { await transaccion.rollback(); return null; }
        const recepcion = (await solicitud.input('entregaFinal',sql.Bit,despacho.entregaFinal)
          .input('cantidadPaquetes',sql.Int,paquetes.reduce((total,p) => total+p.cantidadPaquetes,0))
          .query<RecepcionDespacho>(`
            INSERT dbo.RecepcionesDespacho(despachoId,usuarioRecibeId,entregaFinal,cantidadPaquetes)
            VALUES(@despachoId,@usuarioRecibeId,@entregaFinal,@cantidadPaquetes);
            SELECT r.recepcionId,r.despachoId,d.numeroGuia,r.usuarioRecibeId,u.nombreUsuario,
              r.entregaFinal,r.cantidadPaquetes,r.fechaRecepcion FROM dbo.RecepcionesDespacho r
            JOIN dbo.Despachos d ON d.despachoId=r.despachoId JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId
            WHERE r.recepcionId=SCOPE_IDENTITY();`)).recordset[0]!;
        for (const paquete of paquetes) {
          if (!await this.recibirPaquete(transaccion, paquete.envioId, usuarioRecibeId, recepcion.recepcionId)) {
            await transaccion.rollback(); return null;
          }
        }
        recepciones.push(recepcion);
      }
      await transaccion.commit();
      confirmado = true;
      return recepciones;
    } catch (error) {
      if (!confirmado) await transaccion.rollback();
      throw error;
    }
  }

  async registrarRecepcion(datos: DatosRecepcion): Promise<RecepcionEnvio | null> {
    const resultados = await this.registrarRecepciones([datos.envioId], datos.usuarioRecibeId);
    return resultados?.[0] ?? null;
  }

  async registrarRecepciones(envioIds: number[], usuarioRecibeId: number): Promise<RecepcionEnvio[] | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const transaccion = new sql.Transaction(conexion);
    await transaccion.begin();
    let confirmado = false;
    try {
      const recepciones: RecepcionEnvio[] = [];
      // Un lote cambia la posesion de todos sus paquetes o no cambia ninguno.
      for (const envioId of [...new Set(envioIds)].sort((a, b) => a - b)) {
        const recepcion = await this.recibirPaquete(transaccion, envioId, usuarioRecibeId);
        if (!recepcion) {
          await transaccion.rollback();
          return null;
        }
        recepciones.push(recepcion);
      }
      await transaccion.commit();
      confirmado = true;
      return recepciones;
    } catch (error) {
      if (!confirmado) await transaccion.rollback();
      throw error;
    }
  }
}

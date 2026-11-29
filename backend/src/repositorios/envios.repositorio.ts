import sql from 'mssql';
import type { RecepcionDespacho } from '../modelos/despacho.js';
import type { Configuracion } from '../configuracion/entorno.js';
import { obtenerConexion } from '../baseDatos/conexion.js';
import type { ActualizacionEnvio, DatosEnvio, Envio, PaqueteConSeguimiento, EnvioRecibido, SeguimientoEnvio, DatosRecepcion, RecepcionEnvio } from '../modelos/envio.js';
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
  listarRecepciones(): Promise<RecepcionEnvio[]>;
  usuariosActivos(): Promise<{usuarioId:number; nombreUsuario:string}[]>;
  registrarRecepcion(datos: DatosRecepcion): Promise<RecepcionEnvio | null>;
  registrarRecepciones(envioIds: number[], usuarioRecibeId: number): Promise<RecepcionEnvio[] | null>;
  listarRecepcionesDespachos(): Promise<RecepcionDespacho[]>;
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
        SELECT TOP (1) e.numeroGuia, ruta.puntoOrigen, ruta.puntoDestino,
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
    const resultado = await conexion.request().input('envioId', sql.Int, envioId)
      .input('usuarioId', sql.Int, identidad.usuarioId).query(`
        DELETE dbo.Envios WHERE envioId=@envioId AND usuarioQueRegistraId=@usuarioId AND estadoActual='registrado'
          AND NOT EXISTS (SELECT 1 FROM dbo.DespachoPaquetes dp WHERE dp.envioId=@envioId)`);
    if (!(resultado.rowsAffected[0] ?? 0)) throw new ErrorAplicacion(409, 'PAQUETE_NO_EDITABLE', 'Solo puedes eliminar tus paquetes pendientes de envio');
    return true;
  }

  async listarRecepciones() {
    const c = await obtenerConexion(this.configuracion);
    return (await c.request().query<RecepcionEnvio>(`SELECT r.recepcionId,r.envioId,e.numeroGuia,
      r.usuarioRecibeId,u.nombreUsuario,r.entregaFinal,r.fechaRecepcion FROM dbo.RecepcionesEnvio r
      JOIN dbo.Envios e ON e.envioId=r.envioId JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId
      ORDER BY r.fechaRecepcion DESC`)).recordset;
  }

  async usuariosActivos() {
    const c = await obtenerConexion(this.configuracion);
    return (await c.request().query<{usuarioId:number;nombreUsuario:string}>(
      'SELECT usuarioId,nombreUsuario FROM dbo.Usuarios WHERE activo=1 ORDER BY nombreUsuario')).recordset;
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
          @entregaFinal=CASE WHEN d.puntoDestinoId=receptor.sucursalId THEN 1 ELSE 0 END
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
            JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
            WHERE dp.despachoId=@despachoId AND e.usuarioEnPosesionId=d.usuarioDespachaId
          );
          SELECT r.recepcionId,r.envioId,e.numeroGuia,r.usuarioRecibeId,u.nombreUsuario,r.entregaFinal,r.fechaRecepcion
          FROM dbo.RecepcionesEnvio r JOIN dbo.Envios e ON e.envioId=r.envioId
          JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId WHERE r.recepcionId=@recepcionId;
        END`);
    return resultado.recordset?.[0] ?? null;

  }

  async listarRecepcionesDespachos(): Promise<RecepcionDespacho[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().query<RecepcionDespacho>(`
      SELECT r.recepcionId,r.despachoId,d.numeroGuia,r.usuarioRecibeId,u.nombreUsuario,
        r.entregaFinal,r.cantidadPaquetes,r.fechaRecepcion FROM dbo.RecepcionesDespacho r
      JOIN dbo.Despachos d ON d.despachoId=r.despachoId JOIN dbo.Usuarios u ON u.usuarioId=r.usuarioRecibeId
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
          SELECT CAST(CASE WHEN d.puntoDestinoId=u.sucursalId THEN 1 ELSE 0 END AS BIT) entregaFinal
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

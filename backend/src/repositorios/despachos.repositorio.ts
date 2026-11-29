import sql from 'mssql';
import { obtenerConexion } from '../baseDatos/conexion.js';
import type { Configuracion } from '../configuracion/entorno.js';
import type { DatosDespacho, Despacho, DespachoRecibido } from '../modelos/despacho.js';
import type { Envio } from '../modelos/envio.js';
import type { IdentidadAutenticada } from '../modelos/usuario.js';
import { columnasPaquete } from './envios.repositorio.js';
import { ErrorAplicacion } from '../utilidades/errorAplicacion.js';

const consultarDespachos = (filtro: string) => `SELECT d.despachoId,d.numeroGuia,d.puntoOrigenId,o.nombre puntoOrigen,
        d.puntoDestinoId,dest.nombre puntoDestino,d.usuarioDespachaId,u.nombreUsuario,
        d.estado,d.fechaSalida,d.fechaRecepcion,
        (SELECT MAX(r.fechaRecepcion) FROM dbo.RecepcionesDespacho r WHERE r.despachoId=d.despachoId AND r.usuarioRecibeId=@usuarioId) fechaUltimaRecepcion,
        (SELECT STRING_AGG(CAST(posesion.nombre AS NVARCHAR(MAX)), ', ') FROM (
          SELECT DISTINCT actual.usuarioId, CONCAT(actual.nombres,' ',actual.apellidos,' (',actual.nombreUsuario,')') nombre
          FROM dbo.DespachoPaquetes detalle JOIN dbo.Envios paquete ON paquete.envioId=detalle.envioId
          JOIN dbo.Usuarios actual ON actual.usuarioId=paquete.usuarioEnPosesionId
          WHERE detalle.despachoId=d.despachoId
        ) posesion) enPosesion,
        COUNT(*) cantidadGuias, SUM(e.cantidadPaquetes) cantidadPaquetes,
        STRING_AGG(CAST(e.numeroGuia AS NVARCHAR(MAX)),', ') guias
      FROM dbo.Despachos d JOIN dbo.Sucursales o ON o.sucursalId=d.puntoOrigenId
      JOIN dbo.Sucursales dest ON dest.sucursalId=d.puntoDestinoId
      JOIN dbo.Usuarios u ON u.usuarioId=d.usuarioDespachaId
      JOIN dbo.DespachoPaquetes dp ON dp.despachoId=d.despachoId JOIN dbo.Envios e ON e.envioId=dp.envioId
      WHERE ${filtro}
      GROUP BY d.despachoId,d.numeroGuia,d.puntoOrigenId,o.nombre,d.puntoDestinoId,
        dest.nombre,d.usuarioDespachaId,u.nombreUsuario,d.estado,d.fechaSalida,d.fechaRecepcion
      ORDER BY d.fechaSalida DESC,d.despachoId DESC`;

export class RepositorioDespachosSql {
  constructor(private readonly configuracion: Configuracion) {}

  async listarPaquetesDisponibles(identidad: IdentidadAutenticada): Promise<Envio[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, identidad.usuarioId)
      .input('rol', sql.VarChar(20), identidad.rol).query<Envio>(`
      SELECT ${columnasPaquete} FROM dbo.Envios e JOIN dbo.Usuarios u ON u.usuarioId=e.usuarioQueRegistraId
      WHERE (@rol='administrador' OR e.usuarioEnPosesionId=@usuarioId OR (@rol='supervisor' AND u.rol='usuario'))
        AND e.estadoActual IN ('registrado','en_transito')
        AND NOT EXISTS (
          SELECT 1 FROM dbo.DespachoPaquetes dp
          JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
          WHERE dp.envioId=e.envioId AND d.estado='despachado'
        )
      ORDER BY e.fechaCreacion DESC, e.envioId DESC`)).recordset;
  }

  async listar(identidad: IdentidadAutenticada): Promise<Despacho[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, identidad.usuarioId)
      .input('rol', sql.VarChar(20), identidad.rol).query<Despacho>(consultarDespachos(`
        @rol='administrador' OR d.usuarioDespachaId=@usuarioId OR (@rol='supervisor' AND u.rol='usuario')
        OR EXISTS (SELECT 1 FROM dbo.DespachoPaquetes detalle JOIN dbo.Envios paquete ON paquete.envioId=detalle.envioId
          WHERE detalle.despachoId=d.despachoId AND paquete.usuarioEnPosesionId=@usuarioId)`))).recordset;
  }

  async consultar(numeroGuia: string): Promise<Despacho | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input('usuarioId', sql.Int, 0)
      .input('guia', sql.VarChar(24), numeroGuia)
      .query<Despacho>(consultarDespachos('d.numeroGuia=@guia'));
    return resultado.recordset[0] ?? null;
  }

  async listarRecibidos(usuarioId: number): Promise<DespachoRecibido[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, usuarioId)
      .query<DespachoRecibido>(consultarDespachos(`EXISTS (
        SELECT 1 FROM dbo.RecepcionesDespacho r WHERE r.despachoId=d.despachoId AND r.usuarioRecibeId=@usuarioId
      )`))).recordset;
  }

  async listarDisponiblesParaRecepcion(usuarioId: number): Promise<Despacho[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input('usuarioId', sql.Int, usuarioId)
      .query<Despacho>(consultarDespachos(`d.estado='despachado' AND EXISTS (
        SELECT 1 FROM dbo.DespachoPaquetes detalle JOIN dbo.Envios paquete ON paquete.envioId=detalle.envioId
        WHERE detalle.despachoId=d.despachoId AND paquete.estadoActual='en_transito' AND paquete.usuarioEnPosesionId<>@usuarioId
      )`))).recordset;
  }

  async crear(identidad: IdentidadAutenticada, datos: DatosDespacho): Promise<Despacho | null> {
    if (identidad.sucursalId === datos.puntoDestinoId)
      throw new ErrorAplicacion(400, 'RUTA_INVALIDA', 'El origen y el destino deben ser diferentes');
    if (new Set(datos.envioIds).size !== datos.envioIds.length) return null;
    const conexion = await obtenerConexion(this.configuracion);
    const transaccion = new sql.Transaction(conexion);
    await transaccion.begin();
    let confirmado = false;
    try {
      const ids = [...datos.envioIds].sort((a,b) => a-b);
      const solicitud = new sql.Request(transaccion)
        .input('origen',sql.Int,identidad.sucursalId).input('destino',sql.Int,datos.puntoDestinoId)
        .input('usuario',sql.Int,identidad.usuarioId).input('rol',sql.VarChar(20),identidad.rol);
      const valores = ids.map((id,i) => { solicitud.input(`e${i}`,sql.Int,id); return `(@e${i})`; }).join(',');
      const validos = await solicitud.query<{cantidad:number}>(`
        SELECT COUNT(*) cantidad FROM dbo.Envios e WITH (UPDLOCK,HOLDLOCK)
        JOIN dbo.Usuarios u ON u.usuarioId=e.usuarioQueRegistraId
        WHERE e.envioId IN (SELECT v.id FROM (VALUES ${valores}) v(id))
          AND (@rol='administrador' OR e.usuarioEnPosesionId=@usuario OR (@rol='supervisor' AND u.rol='usuario'))
          AND e.estadoActual IN ('registrado','en_transito')
          AND EXISTS (SELECT 1 FROM dbo.Usuarios WHERE usuarioId=@usuario AND activo=1 AND sucursalId=@origen)
          AND EXISTS (SELECT 1 FROM dbo.Sucursales WHERE sucursalId=@origen AND activo=1)
          AND EXISTS (SELECT 1 FROM dbo.Sucursales WHERE sucursalId=@destino AND activo=1)
          AND NOT EXISTS (
            SELECT 1 FROM dbo.DespachoPaquetes dp
            JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
            WHERE dp.envioId=e.envioId AND d.estado='despachado'
          )`);
      if (validos.recordset[0]?.cantidad !== ids.length) {
        await transaccion.rollback();
        return null;
      }
      const creado = await solicitud.query<{despachoId:number}>(`
        INSERT dbo.Despachos(puntoOrigenId,puntoDestinoId,usuarioDespachaId)
        OUTPUT inserted.despachoId VALUES(@origen,@destino,@usuario)`);
      const id = creado.recordset[0]!.despachoId;
      solicitud.input('despachoId',sql.Int,id);
      await solicitud.query(`
        INSERT dbo.DespachoPaquetes(despachoId,envioId) SELECT @despachoId,v.id FROM (VALUES ${valores}) v(id);
        UPDATE dbo.Envios SET estadoActual='en_transito',usuarioEnPosesionId=@usuario WHERE envioId IN (SELECT v.id FROM (VALUES ${valores}) v(id));`);
      await transaccion.commit();
      confirmado = true;
      return (await this.listar(identidad)).find(d => d.despachoId === id) ?? null;
    } catch (error) {
      if (!confirmado) await transaccion.rollback();
      throw error;
    }
  }
}

import sql from "mssql";
import type { Configuracion } from "../configuracion/entorno.js";
import { obtenerConexion } from "../baseDatos/conexion.js";
import type { Ciudad, Departamento, RegistroAuditoria, Sucursal } from "../modelos/usuario.js";

export interface DatosSucursal { nombre: string; codigo: string; direccion: string; departamentoCodigo: string; ciudadCodigo: string; telefono: string; activo?: boolean; }
export interface UsoSucursal { usuariosActivos: number; enviosActivos: number; }
export interface CatalogoUbicaciones { departamentos: Departamento[]; ciudades: Ciudad[]; }
export interface RepositorioSucursales {
  listar(): Promise<Sucursal[]>;
  listarUbicaciones(): Promise<CatalogoUbicaciones>;
  ubicacionValida(departamentoCodigo: string, ciudadCodigo: string): Promise<boolean>;
  buscarPorCodigo(codigo: string): Promise<Sucursal | null>;
  crear(datos: DatosSucursal, auditoria?: RegistroAuditoria): Promise<Sucursal>;
  actualizar(sucursalId: number, datos: DatosSucursal, auditoria?: RegistroAuditoria): Promise<Sucursal | null>;
  buscarPorId(sucursalId: number): Promise<Sucursal | null>;
  consultarUso(sucursalId: number): Promise<UsoSucursal>;
}

const consultaSucursal = `SELECT s.sucursalId, s.nombre, s.codigo, s.direccion, s.departamentoCodigo,
  d.nombre AS departamento, s.ciudadCodigo, c.nombre AS ciudad, s.telefono, s.activo, s.fechaCreacion
  FROM dbo.Sucursales s INNER JOIN dbo.Departamentos d ON d.codigo = s.departamentoCodigo
  INNER JOIN dbo.Ciudades c ON c.codigo = s.ciudadCodigo`;

export class RepositorioSucursalesSql implements RepositorioSucursales {
  constructor(private readonly configuracion: Configuracion) {}
  async listar(): Promise<Sucursal[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().query<Sucursal>(`${consultaSucursal} ORDER BY s.nombre`)).recordset;
  }
  async listarUbicaciones(): Promise<CatalogoUbicaciones> {
    const conexion = await obtenerConexion(this.configuracion);
    const departamentos = await conexion.request().query<Departamento>("SELECT codigo, nombre, cabecera FROM dbo.Departamentos ORDER BY codigo");
    const ciudades = await conexion.request().query<Ciudad>("SELECT codigo, departamentoCodigo, nombre FROM dbo.Ciudades ORDER BY departamentoCodigo, nombre");
    return { departamentos: departamentos.recordset, ciudades: ciudades.recordset };
  }
  async ubicacionValida(departamentoCodigo: string, ciudadCodigo: string): Promise<boolean> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("departamentoCodigo", sql.Char(2), departamentoCodigo)
      .input("ciudadCodigo", sql.Char(4), ciudadCodigo)
      .query("SELECT TOP 1 1 AS existe FROM dbo.Ciudades WHERE codigo = @ciudadCodigo AND departamentoCodigo = @departamentoCodigo");
    return resultado.recordset.length > 0;
  }
  async buscarPorCodigo(codigo: string): Promise<Sucursal | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("codigo", sql.VarChar(20), codigo).query<Sucursal>(`${consultaSucursal} WHERE s.codigo = @codigo`);
    return resultado.recordset[0] ?? null;
  }
  async buscarPorId(sucursalId: number): Promise<Sucursal | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("sucursalId", sql.Int, sucursalId).query<Sucursal>(`${consultaSucursal} WHERE s.sucursalId = @sucursalId`);
    return resultado.recordset[0] ?? null;
  }
  async consultarUso(sucursalId: number): Promise<UsoSucursal> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("sucursalId", sql.Int, sucursalId).query<UsoSucursal>(`
      SELECT (SELECT COUNT(1) FROM dbo.Usuarios WHERE sucursalId=@sucursalId AND activo=1) usuariosActivos,
        (SELECT COUNT(1) FROM dbo.Despachos WHERE estado='despachado' AND (puntoOrigenId=@sucursalId OR puntoDestinoId=@sucursalId)) enviosActivos`);
    return resultado.recordset[0] ?? { usuariosActivos: 0, enviosActivos: 0 };
  }
  async crear(datos: DatosSucursal, auditoria?: RegistroAuditoria): Promise<Sucursal> {
    const conexion = await obtenerConexion(this.configuracion);
    const solicitud = this.auditar(this.solicitud(conexion.request(), datos), auditoria);
    const resultado = await solicitud.query<Sucursal>(`SET XACT_ABORT ON; BEGIN TRANSACTION; DECLARE @id INT;
      INSERT INTO dbo.Sucursales (nombre, codigo, direccion, ciudad, telefono, departamentoCodigo, ciudadCodigo)
      SELECT @nombre, @codigo, @direccion, c.nombre, @telefono, @departamentoCodigo, @ciudadCodigo FROM dbo.Ciudades c
      WHERE c.codigo = @ciudadCodigo AND c.departamentoCodigo = @departamentoCodigo;
      SET @id = SCOPE_IDENTITY();
      ${auditoria ? "INSERT dbo.AuditoriaAdministrativa(usuarioActorId, accion, entidad, entidadId, detalle) VALUES(@auditoriaActor, @auditoriaAccion, 'sucursal', @id, @auditoriaDetalle);" : ""}
      COMMIT; ${consultaSucursal} WHERE s.sucursalId = @id;`);
    const creada = resultado.recordset[0];
    if (!creada) throw new Error("No se obtuvo la sucursal creada");
    return creada;
  }
  async actualizar(sucursalId: number, datos: DatosSucursal, auditoria?: RegistroAuditoria): Promise<Sucursal | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const solicitud = this.auditar(this.solicitud(conexion.request().input("sucursalId", sql.Int, sucursalId), datos)
      .input("activo", sql.Bit, datos.activo ?? null), auditoria);
    const resultado = await solicitud.query<Sucursal>(`SET XACT_ABORT ON; BEGIN TRANSACTION;
      UPDATE s SET nombre=@nombre, codigo=@codigo, direccion=@direccion, ciudad=c.nombre, telefono=@telefono,
      departamentoCodigo=@departamentoCodigo, ciudadCodigo=@ciudadCodigo, activo=COALESCE(@activo, s.activo) FROM dbo.Sucursales s INNER JOIN dbo.Ciudades c
      ON c.codigo=@ciudadCodigo AND c.departamentoCodigo=@departamentoCodigo WHERE s.sucursalId=@sucursalId;
      IF @@ROWCOUNT > 0 ${auditoria ? "INSERT dbo.AuditoriaAdministrativa(usuarioActorId, accion, entidad, entidadId, detalle) VALUES(@auditoriaActor, @auditoriaAccion, 'sucursal', @sucursalId, @auditoriaDetalle);" : "SET @sucursalId = @sucursalId;"}
      COMMIT; ${consultaSucursal} WHERE s.sucursalId=@sucursalId;`);
    return resultado.recordset[0] ?? null;
  }
  private auditar(solicitud: sql.Request, auditoria?: RegistroAuditoria): sql.Request {
    if (!auditoria) return solicitud;
    return solicitud.input("auditoriaActor", sql.Int, auditoria.usuarioActorId).input("auditoriaAccion", sql.VarChar(40), auditoria.accion)
      .input("auditoriaDetalle", sql.NVarChar(500), auditoria.detalle.slice(0, 500));
  }
  private solicitud(solicitud: sql.Request, datos: DatosSucursal): sql.Request {
    return solicitud.input("nombre", sql.NVarChar(100), datos.nombre).input("codigo", sql.VarChar(20), datos.codigo)
      .input("direccion", sql.NVarChar(200), datos.direccion).input("departamentoCodigo", sql.Char(2), datos.departamentoCodigo)
      .input("ciudadCodigo", sql.Char(4), datos.ciudadCodigo).input("telefono", sql.VarChar(30), datos.telefono);
  }
}

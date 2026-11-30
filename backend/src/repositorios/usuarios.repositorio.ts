import sql from "mssql";
import type { Configuracion } from "../configuracion/entorno.js";
import { obtenerConexion } from "../baseDatos/conexion.js";
import type {
  AuditoriaGuardada,
  CambiosUsuario,
  NuevoUsuario,
  RegistroAuditoria,
  UsuarioGuardado,
} from "../modelos/usuario.js";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";

export interface OpcionesCreacionUsuario {
  debeCambiarContrasena?: boolean;
  auditoria?: RegistroAuditoria;
}

export interface RepositorioUsuarios {
  listar(): Promise<UsuarioGuardado[]>;
  buscarPorId(usuarioId: number): Promise<UsuarioGuardado | null>;
  buscarPorNombreUsuario(
    nombreUsuario: string,
  ): Promise<UsuarioGuardado | null>;
  buscarPorCorreo(correoElectronico: string): Promise<UsuarioGuardado | null>;
  existeAdministradorActivo(): Promise<boolean>;
  existeSucursalActiva(sucursalId: number): Promise<boolean>;
  obtenerSucursalPrincipal(): Promise<number>;
  crear(usuario: NuevoUsuario, opciones?: OpcionesCreacionUsuario): Promise<UsuarioGuardado>;
  actualizar(
    usuarioId: number,
    cambios: CambiosUsuario,
    auditoria?: RegistroAuditoria[],
  ): Promise<UsuarioGuardado | null>;
  cambiarContrasena(usuarioId: number, contrasenaHash: string): Promise<UsuarioGuardado | null>;
  invalidarSesiones(usuarioId: number): Promise<void>;
  listarAuditoria(limite: number): Promise<AuditoriaGuardada[]>;
}

const columnasUsuario = `u.usuarioId, u.nombres, u.apellidos, u.nombreUsuario, u.correoElectronico, u.rol, u.activo,
  u.sucursalId, s.nombre nombreSucursal, u.contrasenaHash, u.debeCambiarContrasena, u.versionSesion, u.fechaCreacion`;
const tablaUsuarios = "dbo.Usuarios u JOIN dbo.Sucursales s ON s.sucursalId = u.sucursalId";

function agregarAuditoria(solicitud: sql.Request, registros: RegistroAuditoria[], entidadIdPredeterminado: string): string {
  return registros.map((registro, indice) => {
    solicitud
      .input(`auditoriaActor${indice}`, sql.Int, registro.usuarioActorId)
      .input(`auditoriaAccion${indice}`, sql.VarChar(40), registro.accion)
      .input(`auditoriaEntidad${indice}`, sql.VarChar(30), registro.entidad)
      .input(`auditoriaEntidadId${indice}`, sql.Int, registro.entidadId ?? null)
      .input(`auditoriaDetalle${indice}`, sql.NVarChar(500), registro.detalle.slice(0, 500));
    return `INSERT dbo.AuditoriaAdministrativa(usuarioActorId, accion, entidad, entidadId, detalle)
      VALUES(@auditoriaActor${indice}, @auditoriaAccion${indice}, @auditoriaEntidad${indice},
        COALESCE(@auditoriaEntidadId${indice}, ${entidadIdPredeterminado}), @auditoriaDetalle${indice});`;
  }).join("\n");
}

export class RepositorioUsuariosSql implements RepositorioUsuarios {
  constructor(private readonly configuracion: Configuracion) {}
  async listar(): Promise<UsuarioGuardado[]> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().query<UsuarioGuardado>(`
      SELECT ${columnasUsuario} FROM ${tablaUsuarios}
      ORDER BY u.fechaCreacion DESC, u.usuarioId DESC`);
    return resultado.recordset;
  }
  async buscarPorId(usuarioId: number): Promise<UsuarioGuardado | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("usuarioId", sql.Int, usuarioId)
      .query<UsuarioGuardado>(`SELECT ${columnasUsuario} FROM ${tablaUsuarios} WHERE u.usuarioId = @usuarioId`);
    return resultado.recordset[0] ?? null;
  }
  private async consultar(
    campo: "nombreUsuario" | "correoElectronico",
    valor: string,
  ): Promise<UsuarioGuardado | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion
      .request()
      .input("valor", sql.NVarChar(160), valor)
      .query<UsuarioGuardado>(`SELECT ${columnasUsuario} FROM ${tablaUsuarios} WHERE u.${campo} = @valor`);
    return resultado.recordset[0] ?? null;
  }
  buscarPorNombreUsuario(nombreUsuario: string) {
    return this.consultar("nombreUsuario", nombreUsuario);
  }
  buscarPorCorreo(correoElectronico: string) {
    return this.consultar("correoElectronico", correoElectronico);
  }
  async existeAdministradorActivo(): Promise<boolean> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion
      .request()
      .query<{ cantidad: number }>(
        "SELECT COUNT(1) AS cantidad FROM dbo.Usuarios WHERE rol = 'administrador' AND activo = 1",
      );
    return (resultado.recordset[0]?.cantidad ?? 0) > 0;
  }
  async existeSucursalActiva(sucursalId: number) {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("sucursalId", sql.Int, sucursalId)
      .query<{ cantidad: number }>("SELECT COUNT(1) cantidad FROM dbo.Sucursales WHERE sucursalId=@sucursalId AND activo=1");
    return (resultado.recordset[0]?.cantidad ?? 0) > 0;
  }
  async obtenerSucursalPrincipal() {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().query<{ sucursalId: number }>(
      "SELECT TOP 1 sucursalId FROM dbo.Sucursales WHERE activo=1 ORDER BY CASE WHEN codigo='PRIN' THEN 0 ELSE 1 END,sucursalId");
    if (!resultado.recordset[0]) throw new Error("No hay sucursal principal");
    return resultado.recordset[0].sucursalId;
  }
  async crear(usuario: NuevoUsuario, opciones: OpcionesCreacionUsuario = {}): Promise<UsuarioGuardado> {
    const conexion = await obtenerConexion(this.configuracion);
    const solicitud = conexion
      .request()
      .input("nombres", sql.NVarChar(80), usuario.nombres)
      .input("sucursalId", sql.Int, usuario.sucursalId)
      .input("apellidos", sql.NVarChar(80), usuario.apellidos)
      .input("nombreUsuario", sql.NVarChar(40), usuario.nombreUsuario)
      .input("correoElectronico", sql.NVarChar(160), usuario.correoElectronico)
      .input("rol", sql.VarChar(20), usuario.rol)
      .input("contrasenaHash", sql.NVarChar(255), usuario.contrasenaHash)
      .input("debeCambiarContrasena", sql.Bit, opciones.debeCambiarContrasena ?? true);
    const auditoria = agregarAuditoria(solicitud, opciones.auditoria ? [opciones.auditoria] : [], "@usuarioCreadoId");
    const resultado = await solicitud.query<UsuarioGuardado>(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      INSERT INTO dbo.Usuarios (nombres, apellidos, nombreUsuario, correoElectronico, rol, contrasenaHash, sucursalId, debeCambiarContrasena)
      VALUES (@nombres, @apellidos, @nombreUsuario, @correoElectronico, @rol, @contrasenaHash, @sucursalId, @debeCambiarContrasena);
      DECLARE @usuarioCreadoId INT = SCOPE_IDENTITY();
      ${auditoria}
      COMMIT;
      SELECT ${columnasUsuario} FROM ${tablaUsuarios} WHERE u.usuarioId = @usuarioCreadoId`);
    const creado = resultado.recordset[0];
    if (!creado) throw new Error("No se obtuvo el usuario creado");
    return creado;
  }
  async actualizar(
    usuarioId: number,
    cambios: CambiosUsuario,
    auditoria: RegistroAuditoria[] = [],
  ): Promise<UsuarioGuardado | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const solicitud = conexion
      .request()
      .input("usuarioId", sql.Int, usuarioId)
      .input("sucursalId", sql.Int, cambios.sucursalId)
      .input("nombres", sql.NVarChar(80), cambios.nombres)
      .input("apellidos", sql.NVarChar(80), cambios.apellidos)
      .input("nombreUsuario", sql.NVarChar(40), cambios.nombreUsuario)
      .input("correoElectronico", sql.NVarChar(160), cambios.correoElectronico)
      .input("rol", sql.VarChar(20), cambios.rol)
      .input("activo", sql.Bit, cambios.activo)
      .input("contrasenaHash", sql.NVarChar(255), cambios.contrasenaHash ?? null);
    const instruccionesAuditoria = agregarAuditoria(solicitud, auditoria, "@usuarioId");
    // Los administradores activos se bloquean durante la transaccion para que dos cambios
    // simultaneos no puedan dejar el sistema sin administradores.
    const resultado = await solicitud.query<UsuarioGuardado & { codigoResultado?: string }>(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      DECLARE @administradoresRestantes INT = (
        SELECT COUNT(1) FROM dbo.Usuarios WITH (UPDLOCK, HOLDLOCK)
        WHERE rol = 'administrador' AND activo = 1 AND usuarioId <> @usuarioId);
      IF EXISTS (SELECT 1 FROM dbo.Usuarios WITH (UPDLOCK, HOLDLOCK) WHERE usuarioId = @usuarioId AND rol = 'administrador' AND activo = 1)
        AND (@rol <> 'administrador' OR @activo = 0) AND @administradoresRestantes = 0
      BEGIN
        ROLLBACK;
        SELECT 'ULTIMO_ADMINISTRADOR' codigoResultado;
        RETURN;
      END;
      UPDATE dbo.Usuarios
      SET nombres = @nombres, apellidos = @apellidos, nombreUsuario = @nombreUsuario,
          correoElectronico = @correoElectronico, rol = @rol, activo = @activo, sucursalId = @sucursalId,
          contrasenaHash = COALESCE(@contrasenaHash, contrasenaHash),
          debeCambiarContrasena = CASE WHEN @contrasenaHash IS NULL THEN debeCambiarContrasena ELSE 1 END,
          versionSesion = versionSesion + CASE WHEN @contrasenaHash IS NOT NULL OR @activo = 0 OR rol <> @rol THEN 1 ELSE 0 END
      WHERE usuarioId = @usuarioId;
      IF @@ROWCOUNT = 0 BEGIN ROLLBACK; RETURN; END;
      ${instruccionesAuditoria}
      COMMIT;
      SELECT ${columnasUsuario} FROM ${tablaUsuarios} WHERE u.usuarioId = @usuarioId`);
    const fila = resultado.recordset?.[0];
    if (fila?.codigoResultado === "ULTIMO_ADMINISTRADOR")
      throw new ErrorAplicacion(409, "ULTIMO_ADMINISTRADOR", "Debe existir al menos un administrador activo");
    return fila ?? null;
  }
  async cambiarContrasena(usuarioId: number, contrasenaHash: string): Promise<UsuarioGuardado | null> {
    const conexion = await obtenerConexion(this.configuracion);
    const resultado = await conexion.request().input("usuarioId", sql.Int, usuarioId)
      .input("contrasenaHash", sql.NVarChar(255), contrasenaHash).query<UsuarioGuardado>(`
        UPDATE dbo.Usuarios SET contrasenaHash = @contrasenaHash, debeCambiarContrasena = 0,
          versionSesion = versionSesion + 1
        WHERE usuarioId = @usuarioId AND activo = 1;
        SELECT ${columnasUsuario} FROM ${tablaUsuarios} WHERE u.usuarioId = @usuarioId AND u.activo = 1`);
    return resultado.recordset[0] ?? null;
  }
  async invalidarSesiones(usuarioId: number): Promise<void> {
    const conexion = await obtenerConexion(this.configuracion);
    await conexion.request().input("usuarioId", sql.Int, usuarioId)
      .query("UPDATE dbo.Usuarios SET versionSesion = versionSesion + 1 WHERE usuarioId = @usuarioId");
  }
  async listarAuditoria(limite: number): Promise<AuditoriaGuardada[]> {
    const conexion = await obtenerConexion(this.configuracion);
    return (await conexion.request().input("limite", sql.Int, limite).query<AuditoriaGuardada>(`
      SELECT TOP (@limite) a.auditoriaId, a.usuarioActorId, actor.nombreUsuario nombreUsuarioActor, a.accion,
        a.entidad, a.entidadId, a.detalle, a.fechaAccion
      FROM dbo.AuditoriaAdministrativa a JOIN dbo.Usuarios actor ON actor.usuarioId = a.usuarioActorId
      ORDER BY a.fechaAccion DESC, a.auditoriaId DESC`)).recordset;
  }
}

import type {
  AuditoriaGuardada,
  CambiosUsuario,
  NuevoUsuario,
  RegistroAuditoria,
  UsuarioGuardado,
} from "../modelos/usuario.js";
import type { OpcionesCreacionUsuario, RepositorioUsuarios } from "../repositorios/usuarios.repositorio.js";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";

export class RepositorioUsuariosMemoria implements RepositorioUsuarios {
  usuarios: UsuarioGuardado[] = [];
  auditoria: AuditoriaGuardada[] = [];
  listar() {
    return Promise.resolve([...this.usuarios].reverse());
  }
  buscarPorId(usuarioId: number) {
    return Promise.resolve(this.usuarios.find((usuario) => usuario.usuarioId === usuarioId) ?? null);
  }
  buscarPorNombreUsuario(nombreUsuario: string) {
    return Promise.resolve(
      this.usuarios.find(
        (usuario) => usuario.nombreUsuario === nombreUsuario,
      ) ?? null,
    );
  }
  buscarPorCorreo(correoElectronico: string) {
    return Promise.resolve(
      this.usuarios.find(
        (usuario) => usuario.correoElectronico === correoElectronico,
      ) ?? null,
    );
  }
  existeAdministradorActivo() {
    return Promise.resolve(
      this.usuarios.some(
        (usuario) => usuario.rol === "administrador" && usuario.activo,
      ),
    );
  }
  existeSucursalActiva(sucursalId: number) { return Promise.resolve(sucursalId > 0); }
  obtenerSucursalPrincipal() { return Promise.resolve(1); }
  private auditar(registros: RegistroAuditoria[], entidadId: number) {
    for (const registro of registros)
      this.auditoria.push({
        ...registro,
        entidadId: registro.entidadId ?? entidadId,
        auditoriaId: this.auditoria.length + 1,
        nombreUsuarioActor: this.usuarios.find((usuario) => usuario.usuarioId === registro.usuarioActorId)?.nombreUsuario ?? "",
        fechaAccion: new Date(),
      });
  }
  crear(nuevo: NuevoUsuario, opciones: OpcionesCreacionUsuario = {}) {
    const usuario: UsuarioGuardado = {
      ...nuevo,
      nombreSucursal: 'Sucursal de prueba',
      usuarioId: this.usuarios.length + 1,
      activo: true,
      debeCambiarContrasena: opciones.debeCambiarContrasena ?? true,
      versionSesion: 0,
      fechaCreacion: new Date("2026-08-15T00:00:00Z"),
    };
    this.usuarios.push(usuario);
    this.auditar(opciones.auditoria ? [opciones.auditoria] : [], usuario.usuarioId);
    return Promise.resolve(usuario);
  }
  actualizar(usuarioId: number, cambios: CambiosUsuario, auditoria: RegistroAuditoria[] = []) {
    const indice = this.usuarios.findIndex(
      (usuario) => usuario.usuarioId === usuarioId,
    );
    const actual = this.usuarios[indice];
    if (!actual) return Promise.resolve(null);
    const quedanAdministradores = this.usuarios.some(
      (usuario) => usuario.usuarioId !== usuarioId && usuario.rol === "administrador" && usuario.activo,
    );
    if (actual.rol === "administrador" && actual.activo && (cambios.rol !== "administrador" || !cambios.activo) && !quedanAdministradores)
      return Promise.reject(new ErrorAplicacion(409, "ULTIMO_ADMINISTRADOR", "Debe existir al menos un administrador activo"));
    const actualizado: UsuarioGuardado = {
      ...actual,
      ...cambios,
      contrasenaHash: cambios.contrasenaHash ?? actual.contrasenaHash,
      debeCambiarContrasena: cambios.contrasenaHash
        ? true
        : actual.debeCambiarContrasena,
      versionSesion: actual.versionSesion + (cambios.contrasenaHash || !cambios.activo || cambios.rol !== actual.rol ? 1 : 0),
    };
    this.usuarios[indice] = actualizado;
    this.auditar(auditoria, usuarioId);
    return Promise.resolve(actualizado);
  }
  cambiarContrasena(usuarioId: number, contrasenaHash: string) {
    const usuario = this.usuarios.find((candidato) => candidato.usuarioId === usuarioId && candidato.activo);
    if (!usuario) return Promise.resolve(null);
    usuario.contrasenaHash = contrasenaHash;
    usuario.debeCambiarContrasena = false;
    usuario.versionSesion += 1;
    return Promise.resolve(usuario);
  }
  invalidarSesiones(usuarioId: number) {
    const usuario = this.usuarios.find((candidato) => candidato.usuarioId === usuarioId);
    if (usuario) usuario.versionSesion += 1;
    return Promise.resolve();
  }
  listarAuditoria(limite: number) {
    return Promise.resolve([...this.auditoria].reverse().slice(0, limite));
  }
}

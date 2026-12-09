import type { Request, Response } from "express";
import type { Configuracion } from "../configuracion/entorno.js";
import type { IdentidadAutenticada } from "../modelos/usuario.js";
import { NOMBRE_COOKIE } from "../middlewares/autenticacion.js";
import type { ServicioLimiteIntentos } from "../servicios/limiteIntentos.servicio.js";
import type { ServicioSesion } from "../servicios/sesion.servicio.js";
import type { ServicioUsuarios } from "../servicios/usuarios.servicio.js";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";
import { cambioContrasenaEsquema, inicioSesionEsquema } from "../validaciones/usuario.validacion.js";

const identidadPublica = (identidad: IdentidadAutenticada) => ({
  usuarioId: identidad.usuarioId,
  nombreUsuario: identidad.nombreUsuario,
  rol: identidad.rol,
  sucursalId: identidad.sucursalId,
  nombreCompleto: identidad.nombreCompleto,
  debeCambiarContrasena: Boolean(identidad.debeCambiarContrasena),
});

export class ControladorAutenticacion {
  constructor(
    private usuarios: ServicioUsuarios,
    private sesion: ServicioSesion,
    private configuracion: Configuracion,
    private limiteIntentos: ServicioLimiteIntentos,
  ) {}
  private guardarCookie(respuesta: Response, identidad: IdentidadAutenticada): void {
    respuesta.cookie(NOMBRE_COOKIE, this.sesion.crearToken(identidad), {
      httpOnly: true,
      secure: this.configuracion.produccion,
      sameSite: "strict",
      maxAge: 8 * 60 * 60 * 1000,
      path: "/",
    });
  }
  iniciar = async (solicitud: Request, respuesta: Response): Promise<void> => {
    const entrada = inicioSesionEsquema.parse(solicitud.body);
    const direccion = solicitud.ip ?? "desconocida";
    this.limiteIntentos.comprobar(entrada.nombreUsuario, direccion);
    let identidad: IdentidadAutenticada;
    try {
      identidad = await this.usuarios.iniciarSesion(entrada.nombreUsuario, entrada.contrasena);
    } catch (error) {
      if (error instanceof ErrorAplicacion && error.codigo === "CREDENCIALES_INVALIDAS")
        this.limiteIntentos.registrarFallo(entrada.nombreUsuario, direccion);
      throw error;
    }
    this.limiteIntentos.registrarExito(entrada.nombreUsuario, direccion);
    this.guardarCookie(respuesta, identidad);
    respuesta.json({ usuario: identidadPublica(identidad) });
  };
  actual = async (solicitud: Request, respuesta: Response): Promise<void> => {
    respuesta.json({ usuario: identidadPublica(solicitud.identidad!) });
  };
  cambiarContrasena = async (solicitud: Request, respuesta: Response): Promise<void> => {
    const entrada = cambioContrasenaEsquema.parse(solicitud.body);
    const identidad = await this.usuarios.cambiarContrasena(
      solicitud.identidad!,
      entrada.contrasenaActual,
      entrada.contrasenaNueva,
    );
    this.guardarCookie(respuesta, identidad);
    respuesta.json({ usuario: identidadPublica(identidad) });
  };
  cerrar = async (solicitud: Request, respuesta: Response): Promise<void> => {
    await this.usuarios.cerrarSesion(solicitud.identidad!);
    respuesta.clearCookie(NOMBRE_COOKIE, {
      httpOnly: true,
      secure: this.configuracion.produccion,
      sameSite: "strict",
      path: "/",
    });
    respuesta.status(204).end();
  };
}

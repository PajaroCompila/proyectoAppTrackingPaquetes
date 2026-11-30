import type { NextFunction, Request, Response } from "express";
import type { ServicioSesion } from "../servicios/sesion.servicio.js";
import type { ServicioUsuarios } from "../servicios/usuarios.servicio.js";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";
export const NOMBRE_COOKIE = "sesionTracking";

interface OpcionesAutenticacion {
  permitirCambioPendiente?: boolean;
}

export function autenticar(sesion: ServicioSesion, usuarios: ServicioUsuarios, opciones: OpcionesAutenticacion = {}) {
  return async (
    solicitud: Request,
    _respuesta: Response,
    siguiente: NextFunction,
  ): Promise<void> => {
    const token = solicitud.cookies[NOMBRE_COOKIE] as string | undefined;
    if (!token)
      return siguiente(
        new ErrorAplicacion(401, "SESION_REQUERIDA", "Debes iniciar sesión"),
      );
    try {
      const identidad = sesion.validarToken(token);
      solicitud.identidad = await usuarios.obtenerIdentidadActual(identidad);
      if (solicitud.identidad.debeCambiarContrasena && !opciones.permitirCambioPendiente)
        return siguiente(
          new ErrorAplicacion(403, "CAMBIO_CONTRASENA_REQUERIDO", "Debes cambiar tu contraseña temporal antes de continuar"),
        );
      siguiente();
    } catch (error) {
      siguiente(error);
    }
  };
}
export function exigirOrigen(origenPermitido: string) {
  return (
    solicitud: Request,
    _respuesta: Response,
    siguiente: NextFunction,
  ): void => {
    if (
      solicitud.method !== "GET" &&
      solicitud.get("origin") !== origenPermitido
    )
      return siguiente(
        new ErrorAplicacion(
          403,
          "ORIGEN_NO_PERMITIDO",
          "La solicitud no está permitida",
        ),
      );
    siguiente();
  };
}
export function agregarCabecerasSeguridad(produccion: boolean) {
  return (_solicitud: Request, respuesta: Response, siguiente: NextFunction): void => {
    respuesta.setHeader("X-Content-Type-Options", "nosniff");
    respuesta.setHeader("X-Frame-Options", "DENY");
    respuesta.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    respuesta.setHeader("Referrer-Policy", "no-referrer");
    respuesta.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    respuesta.setHeader("Cache-Control", "no-store");
    if (produccion) respuesta.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    siguiente();
  };
}

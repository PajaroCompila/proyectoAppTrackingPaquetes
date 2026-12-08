import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";
import { escribirEnConsola, type EscribirBitacora } from "./bitacora.js";

export function crearManejadorErrores(
  escribir: EscribirBitacora = escribirEnConsola,
): ErrorRequestHandler {
  return (error: unknown, solicitud, respuesta, _siguiente) => {
    if (error instanceof ZodError) {
      respuesta.status(400).json({
        codigo: "DATOS_INVALIDOS",
        mensaje: error.issues[0]?.message ?? "Revisa los datos ingresados",
      });
      return;
    }
    if (error instanceof ErrorAplicacion) {
      respuesta
        .status(error.estado)
        .json({ codigo: error.codigo, mensaje: error.message });
      return;
    }
    // Los errores no controlados se registran en la bitácora del servidor;
    // al cliente solo se le entrega un mensaje genérico.
    escribir(
      JSON.stringify({
        fecha: new Date().toISOString(),
        nivel: "error",
        metodo: solicitud.method,
        ruta: solicitud.originalUrl.split("?")[0],
        mensaje: error instanceof Error ? error.message : String(error),
      }),
    );
    respuesta.status(500).json({
      codigo: "ERROR_INTERNO",
      mensaje: "No fue posible completar la solicitud",
    });
  };
}

export const manejarErrores: ErrorRequestHandler = crearManejadorErrores();

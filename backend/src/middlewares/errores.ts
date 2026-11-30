import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";

interface ErrorConTipo {
  type?: string;
  number?: number;
  originalError?: { info?: { number?: number } };
}

const numeroErrorSql = (error: ErrorConTipo): number | undefined =>
  error.number ?? error.originalError?.info?.number;

export const manejarErrores: ErrorRequestHandler = (
  error: unknown,
  _solicitud,
  respuesta,
  _siguiente,
) => {
  if (error instanceof ZodError) {
    respuesta
      .status(400)
      .json({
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
  const errorConTipo = (error ?? {}) as ErrorConTipo;
  if (errorConTipo.type === "entity.parse.failed") {
    respuesta.status(400).json({ codigo: "JSON_INVALIDO", mensaje: "El cuerpo de la solicitud no es un JSON válido" });
    return;
  }
  if (errorConTipo.type === "entity.too.large") {
    respuesta.status(413).json({ codigo: "SOLICITUD_DEMASIADO_GRANDE", mensaje: "La solicitud excede el tamaño permitido" });
    return;
  }
  if (numeroErrorSql(errorConTipo) === 50010) {
    respuesta.status(409).json({ codigo: "ULTIMO_ADMINISTRADOR", mensaje: "Debe existir al menos un administrador activo" });
    return;
  }
  respuesta
    .status(500)
    .json({
      codigo: "ERROR_INTERNO",
      mensaje: "No fue posible completar la solicitud",
    });
};

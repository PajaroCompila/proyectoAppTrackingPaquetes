import type { RequestHandler } from "express";

export type EscribirBitacora = (linea: string) => void;

export const escribirEnConsola: EscribirBitacora = (linea) => console.log(linea);

function nivelSegunEstado(estado: number): "info" | "advertencia" | "error" {
  if (estado >= 500) return "error";
  if (estado >= 400) return "advertencia";
  return "info";
}

// Registra cada solicitud como una línea JSON. No registra cuerpos,
// cookies ni cabeceras para evitar guardar contraseñas o tokens.
export function registrarSolicitudes(escribir: EscribirBitacora): RequestHandler {
  return (solicitud, respuesta, siguiente) => {
    const inicio = process.hrtime.bigint();
    respuesta.on("finish", () => {
      const duracionMs = Number((process.hrtime.bigint() - inicio) / 1_000_000n);
      escribir(
        JSON.stringify({
          fecha: new Date().toISOString(),
          nivel: nivelSegunEstado(respuesta.statusCode),
          metodo: solicitud.method,
          ruta: solicitud.originalUrl.split("?")[0],
          estado: respuesta.statusCode,
          duracionMs,
          usuarioId: solicitud.identidad?.usuarioId ?? null,
        }),
      );
    });
    siguiente();
  };
}

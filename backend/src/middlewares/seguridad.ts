import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";

export const INTENTOS_INICIO_SESION = 5;
export const VENTANA_INICIO_SESION_MS = 15 * 60 * 1000;

// Cabeceras para las respuestas de la API: la API solo entrega JSON,
// por lo que la política de contenido no permite cargar ningún recurso.
export function cabecerasSeguridad(): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        "default-src": ["'none'"],
        "frame-ancestors": ["'none'"],
        "base-uri": ["'none'"],
        "form-action": ["'none'"],
      },
    },
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
    frameguard: { action: "deny" },
    crossOriginResourcePolicy: { policy: "same-site" },
  });
}

// La documentación interactiva necesita cargar sus propios scripts, estilos e imágenes.
export function cabecerasDocumentacion(): RequestHandler {
  return helmet.contentSecurityPolicy({
    useDefaults: false,
    directives: {
      "default-src": ["'self'"],
      "script-src": ["'self'"],
      "style-src": ["'self'", "'unsafe-inline'"],
      "img-src": ["'self'", "data:"],
      "font-src": ["'self'", "data:"],
      "connect-src": ["'self'"],
      "object-src": ["'none'"],
      "frame-ancestors": ["'none'"],
    },
  });
}

// Limita los intentos fallidos de inicio de sesión por dirección de origen.
// Los inicios de sesión correctos no se contabilizan.
export function limitarInicioSesion(
  intentos = INTENTOS_INICIO_SESION,
  ventanaMs = VENTANA_INICIO_SESION_MS,
): RequestHandler {
  const minutos = Math.ceil(ventanaMs / 60000);
  return rateLimit({
    windowMs: ventanaMs,
    limit: intentos,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_solicitud, respuesta) => {
      respuesta.status(429).json({
        codigo: "DEMASIADOS_INTENTOS",
        mensaje: `Demasiados intentos fallidos. Intenta de nuevo en ${minutos} minutos.`,
      });
    },
  });
}

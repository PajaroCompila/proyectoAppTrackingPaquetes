import type { RequestHandler } from "express";
import helmet from "helmet";

// Cabeceras para las respuestas de la API: la API solo entrega JSON,
// por lo que la política de contenido no permite cargar ningún recurso.
export function cabecerasSeguridad(): RequestHandler {
  const cabeceras = helmet({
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
  // Las respuestas de la API contienen datos de la sesión: no se guardan en caché.
  return (solicitud, respuesta, siguiente) => {
    respuesta.setHeader("Cache-Control", "no-store");
    cabeceras(solicitud, respuesta, siguiente);
  };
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

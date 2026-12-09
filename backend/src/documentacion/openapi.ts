import { z } from "zod";
import { despachoEsquema } from "../controladores/despachos.controlador.js";
import {
  actualizacionEnvioEsquema,
  anulacionPaqueteEsquema,
  datosEnvioEsquema,
  recepcionDespachosEsquema,
  recepcionEnvioEsquema,
  recepcionLoteEsquema,
} from "../validaciones/envio.validacion.js";
import { datosSucursalEsquema } from "../validaciones/sucursal.validacion.js";
import {
  actualizacionUsuarioEsquema,
  cambioContrasenaEsquema,
  inicioSesionEsquema,
  registroUsuarioEsquema,
} from "../validaciones/usuario.validacion.js";

type Metodo = "get" | "post" | "patch" | "delete";

export interface RutaDocumentada {
  metodo: Metodo;
  ruta: string;
  etiqueta: string;
  resumen: string;
  publica?: boolean;
  cuerpo?: z.ZodType;
  exito: number;
}

// Lista de rutas expuestas por crearAplicacion. Una prueba automatizada
// compara esta lista con las rutas registradas en Express.
export const rutasDocumentadas: RutaDocumentada[] = [
  { metodo: "get", ruta: "/api/salud", etiqueta: "Operación", resumen: "Estado de la API y de la conexión con la base de datos", publica: true, exito: 200 },
  { metodo: "post", ruta: "/api/sesion/iniciar", etiqueta: "Sesión", resumen: "Iniciar sesión; entrega la cookie de sesión HttpOnly", publica: true, cuerpo: inicioSesionEsquema, exito: 200 },
  { metodo: "get", ruta: "/api/sesion/actual", etiqueta: "Sesión", resumen: "Identidad de la sesión actual", exito: 200 },
  { metodo: "post", ruta: "/api/sesion/cerrar", etiqueta: "Sesión", resumen: "Cerrar la sesión", exito: 204 },
  { metodo: "post", ruta: "/api/sesion/contrasena", etiqueta: "Sesión", resumen: "Cambiar la contraseña propia; invalida las sesiones anteriores", cuerpo: cambioContrasenaEsquema, exito: 200 },
  { metodo: "get", ruta: "/api/auditoria", etiqueta: "Usuarios", resumen: "Bitácora de acciones administrativas (solo administrador)", exito: 200 },
  { metodo: "post", ruta: "/api/usuarios", etiqueta: "Usuarios", resumen: "Crear una cuenta según la jerarquía de roles", cuerpo: registroUsuarioEsquema, exito: 201 },
  { metodo: "get", ruta: "/api/usuarios", etiqueta: "Usuarios", resumen: "Listar las cuentas visibles para el rol autenticado", exito: 200 },
  { metodo: "patch", ruta: "/api/usuarios/:usuarioId", etiqueta: "Usuarios", resumen: "Actualizar una cuenta según la jerarquía de roles", cuerpo: actualizacionUsuarioEsquema, exito: 200 },
  { metodo: "get", ruta: "/api/ubicaciones", etiqueta: "Sucursales", resumen: "Catálogo de departamentos y ciudades", exito: 200 },
  { metodo: "get", ruta: "/api/sucursales", etiqueta: "Sucursales", resumen: "Listar sucursales", exito: 200 },
  { metodo: "post", ruta: "/api/sucursales", etiqueta: "Sucursales", resumen: "Crear una sucursal (solo administrador)", cuerpo: datosSucursalEsquema, exito: 201 },
  { metodo: "patch", ruta: "/api/sucursales/:sucursalId", etiqueta: "Sucursales", resumen: "Actualizar una sucursal (solo administrador)", cuerpo: datosSucursalEsquema, exito: 200 },
  { metodo: "get", ruta: "/api/envios/guia/:numeroGuia/historial", etiqueta: "Paquetes (guía PA)", resumen: "Historial cronológico y cadena de custodia de un paquete", exito: 200 },
  { metodo: "get", ruta: "/api/envios/guia/:numeroGuia", etiqueta: "Paquetes (guía PA)", resumen: "Consultar un paquete y su recorrido por número de guía PA", exito: 200 },
  { metodo: "get", ruta: "/api/envios", etiqueta: "Paquetes (guía PA)", resumen: "Listar los paquetes visibles para el rol autenticado", exito: 200 },
  { metodo: "post", ruta: "/api/envios", etiqueta: "Paquetes (guía PA)", resumen: "Registrar un paquete y generar su guía PA", cuerpo: datosEnvioEsquema, exito: 201 },
  { metodo: "patch", ruta: "/api/envios/:envioId", etiqueta: "Paquetes (guía PA)", resumen: "Editar un paquete pendiente (solo su creador)", cuerpo: actualizacionEnvioEsquema, exito: 200 },
  { metodo: "delete", ruta: "/api/envios/:envioId", etiqueta: "Paquetes (guía PA)", resumen: "Eliminar un paquete pendiente (solo su creador)", exito: 204 },
  { metodo: "post", ruta: "/api/envios/:envioId/anular", etiqueta: "Paquetes (guía PA)", resumen: "Anular un paquete con historial, registrando el motivo", cuerpo: anulacionPaqueteEsquema, exito: 200 },
  { metodo: "get", ruta: "/api/recepciones", etiqueta: "Recepciones", resumen: "Listar recepciones de paquetes", exito: 200 },
  { metodo: "get", ruta: "/api/recepciones/despachos", etiqueta: "Recepciones", resumen: "Listar recepciones de envíos", exito: 200 },
  { metodo: "post", ruta: "/api/recepciones/despachos/lote", etiqueta: "Recepciones", resumen: "Registrar la recepción de varios envíos en un solo lote", cuerpo: recepcionDespachosEsquema, exito: 201 },
  { metodo: "get", ruta: "/api/recepciones/envios", etiqueta: "Recepciones", resumen: "Paquetes disponibles para que el usuario autenticado los reciba", exito: 200 },
  { metodo: "get", ruta: "/api/seguimiento/recibidos", etiqueta: "Seguimiento", resumen: "Paquetes recibidos por el usuario autenticado", exito: 200 },
  { metodo: "get", ruta: "/api/recepciones/usuarios", etiqueta: "Recepciones", resumen: "Usuarios activos que pueden recibir", exito: 200 },
  { metodo: "post", ruta: "/api/recepciones", etiqueta: "Recepciones", resumen: "Registrar la recepción de un paquete", cuerpo: recepcionEnvioEsquema, exito: 201 },
  { metodo: "post", ruta: "/api/recepciones/lote", etiqueta: "Recepciones", resumen: "Registrar la recepción de varios paquetes en un solo lote", cuerpo: recepcionLoteEsquema, exito: 201 },
  { metodo: "get", ruta: "/api/despachos/guia/:numeroGuia", etiqueta: "Envíos (guía EN)", resumen: "Consultar un envío y sus paquetes por número de guía EN", exito: 200 },
  { metodo: "get", ruta: "/api/seguimiento/despachos/recibidos", etiqueta: "Seguimiento", resumen: "Envíos recibidos por el usuario autenticado", exito: 200 },
  { metodo: "get", ruta: "/api/recepciones/despachos/disponibles", etiqueta: "Recepciones", resumen: "Envíos disponibles para que el usuario autenticado los reciba", exito: 200 },
  { metodo: "get", ruta: "/api/despachos", etiqueta: "Envíos (guía EN)", resumen: "Listar los envíos visibles para el rol autenticado", exito: 200 },
  { metodo: "get", ruta: "/api/despachos/paquetes", etiqueta: "Envíos (guía EN)", resumen: "Paquetes que el rol autenticado puede incluir en un envío", exito: 200 },
  { metodo: "post", ruta: "/api/despachos", etiqueta: "Envíos (guía EN)", resumen: "Registrar un envío con sus paquetes y sucursal de destino", cuerpo: despachoEsquema, exito: 201 },
];

const descripcionesEstado: Record<number, string> = {
  200: "Solicitud completada",
  201: "Registro creado",
  204: "Operación completada sin contenido",
};

function rutaOpenApi(ruta: string): string {
  return ruta.replace(/:([a-zA-Z]+)/g, "{$1}");
}

function parametrosDeRuta(ruta: string) {
  return [...ruta.matchAll(/:([a-zA-Z]+)/g)].map((coincidencia) => {
    const nombre = coincidencia[1]!;
    const esGuia = nombre === "numeroGuia";
    return {
      name: nombre,
      in: "path",
      required: true,
      schema: esGuia ? { type: "string", example: "PA-2026-000001" } : { type: "integer", minimum: 1 },
    };
  });
}

export function crearEspecificacionOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const ruta of rutasDocumentadas) {
    const operaciones = (paths[rutaOpenApi(ruta.ruta)] ??= {});
    const respuestas: Record<string, unknown> = {
      [ruta.exito]: ruta.exito === 204
        ? { description: descripcionesEstado[204] }
        : { description: descripcionesEstado[ruta.exito], content: { "application/json": { schema: { type: "object" } } } },
      400: { $ref: "#/components/responses/DatosInvalidos" },
      500: { $ref: "#/components/responses/ErrorInterno" },
    };
    if (!ruta.publica) {
      respuestas[401] = { $ref: "#/components/responses/SesionRequerida" };
      respuestas[403] = { $ref: "#/components/responses/AccesoDenegado" };
    }
    if (ruta.ruta === "/api/sesion/iniciar") {
      respuestas[401] = { $ref: "#/components/responses/CredencialesIncorrectas" };
      respuestas[429] = { $ref: "#/components/responses/DemasiadosIntentos" };
    }
    if (ruta.ruta === "/api/salud") {
      respuestas[503] = { description: "La API responde, pero la base de datos no está disponible" };
    }
    operaciones[ruta.metodo] = {
      tags: [ruta.etiqueta],
      summary: ruta.resumen,
      ...(ruta.publica ? { security: [] } : {}),
      ...(parametrosDeRuta(ruta.ruta).length ? { parameters: parametrosDeRuta(ruta.ruta) } : {}),
      ...(ruta.cuerpo
        ? { requestBody: { required: true, content: { "application/json": { schema: z.toJSONSchema(ruta.cuerpo, { io: "input" }) } } } }
        : {}),
      responses: respuestas,
    };
  }
  const error = { $ref: "#/components/schemas/Error" };
  const respuestaError = (descripcion: string) => ({ description: descripcion, content: { "application/json": { schema: error } } });
  return {
    openapi: "3.1.0",
    info: {
      title: "API de App Tracking de Paquetes",
      version: "1.1.0",
      description:
        "API REST para registrar paquetes (guía PA), agruparlos en envíos (guía EN), registrar recepciones y consultar su trazabilidad. " +
        "La autenticación usa una cookie HttpOnly llamada sesionTracking. Las operaciones distintas de GET exigen el encabezado Origin del frontend autorizado.",
    },
    servers: [{ url: "/" }],
    security: [{ cookieSesion: [] }],
    paths,
    components: {
      securitySchemes: {
        cookieSesion: { type: "apiKey", in: "cookie", name: "sesionTracking" },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["codigo", "mensaje"],
          properties: { codigo: { type: "string" }, mensaje: { type: "string" } },
        },
      },
      responses: {
        DatosInvalidos: respuestaError("Los datos no cumplen la validación"),
        SesionRequerida: respuestaError("Falta la sesión o no es válida"),
        AccesoDenegado: respuestaError("El rol autenticado no tiene permiso o el origen no está autorizado"),
        CredencialesIncorrectas: respuestaError("Usuario o contraseña incorrectos"),
        DemasiadosIntentos: respuestaError("Se superó el límite de intentos fallidos de inicio de sesión"),
        ErrorInterno: respuestaError("Error no controlado; se registra en la bitácora del servidor"),
      },
    },
  };
}

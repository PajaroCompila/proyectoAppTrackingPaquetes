import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import swaggerUi from "swagger-ui-express";
import type { Configuracion } from "./configuracion/entorno.js";
import { ControladorAutenticacion } from "./controladores/autenticacion.controlador.js";
import { ControladorUsuarios } from "./controladores/usuarios.controlador.js";
import { ControladorSucursales } from "./controladores/sucursales.controlador.js";
import { ControladorEnvios } from "./controladores/envios.controlador.js";
import { ControladorDespachos } from "./controladores/despachos.controlador.js";
import { autenticar, exigirOrigen } from "./middlewares/autenticacion.js";
import { crearManejadorErrores } from "./middlewares/errores.js";
import { escribirEnConsola, registrarSolicitudes, type EscribirBitacora } from "./middlewares/bitacora.js";
import { cabecerasDocumentacion, cabecerasSeguridad } from "./middlewares/seguridad.js";
import { crearEspecificacionOpenApi } from "./documentacion/openapi.js";
import type { RepositorioUsuarios } from "./repositorios/usuarios.repositorio.js";
import type { RepositorioSucursales } from "./repositorios/sucursales.repositorio.js";
import type { RepositorioEnvios } from "./repositorios/envios.repositorio.js";
import type { RepositorioDespachosSql } from "./repositorios/despachos.repositorio.js";
import { ServicioSesion } from "./servicios/sesion.servicio.js";
import { ServicioUsuarios } from "./servicios/usuarios.servicio.js";
import { ServicioSucursales } from "./servicios/sucursales.servicio.js";
import { ServicioEnvios } from "./servicios/envios.servicio.js";
import { ServicioLimiteIntentos } from "./servicios/limiteIntentos.servicio.js";

export interface OpcionesAplicacion {
  /** Comprueba la conexión con la base de datos para /api/salud. */
  verificarBaseDatos?: () => Promise<void>;
  /** Destino de la bitácora; por defecto, la salida estándar. */
  escribirBitacora?: EscribirBitacora;
}

export function crearAplicacion(
  configuracion: Configuracion,
  repositorio: RepositorioUsuarios,
  repositorioSucursales?: RepositorioSucursales,
  repositorioEnvios?: RepositorioEnvios,
  repositorioDespachos?: RepositorioDespachosSql,
  limiteIntentos: ServicioLimiteIntentos = new ServicioLimiteIntentos(),
  opciones: OpcionesAplicacion = {},
): Express {
  const aplicacion = express();
  const escribirBitacora =
    opciones.escribirBitacora ?? (process.env.VITEST ? () => undefined : escribirEnConsola);
  const usuarios = new ServicioUsuarios(repositorio);
  const sesion = new ServicioSesion(
    configuracion.tokenSecreto,
    configuracion.tokenDuracion,
  );
  const autenticacion = new ControladorAutenticacion(
    usuarios,
    sesion,
    configuracion,
    limiteIntentos,
  );
  const controladorUsuarios = new ControladorUsuarios(usuarios);
  const sucursales = repositorioSucursales
    ? new ServicioSucursales(repositorioSucursales)
    : null;
  const controladorSucursales = sucursales
    ? new ControladorSucursales(sucursales)
    : null;
  const envios = repositorioEnvios
    ? new ServicioEnvios(repositorioEnvios)
    : null;
  const controladorEnvios = envios ? new ControladorEnvios(envios) : null;
  const controladorDespachos = repositorioDespachos
    ? new ControladorDespachos(repositorioDespachos)
    : null;
  const requiereSesion = autenticar(sesion, usuarios);
  const requiereSesionConCambioPendiente = autenticar(sesion, usuarios, { permitirCambioPendiente: true });

  aplicacion.disable("x-powered-by");
  aplicacion.use(registrarSolicitudes(escribirBitacora));
  aplicacion.use(cabecerasSeguridad());
  aplicacion.use(
    cors({
      origin: configuracion.origenFrontend,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE"],
    }),
  );
  aplicacion.use(express.json({ limit: "20kb" }));
  aplicacion.use(cookieParser());
  aplicacion.use(exigirOrigen(configuracion.origenFrontend));

  aplicacion.get("/api/salud", async (_solicitud, respuesta) => {
    let baseDatos: "disponible" | "no_disponible" | "no_configurada" = "no_configurada";
    if (opciones.verificarBaseDatos) {
      try {
        await opciones.verificarBaseDatos();
        baseDatos = "disponible";
      } catch {
        baseDatos = "no_disponible";
      }
    }
    const disponible = baseDatos !== "no_disponible";
    respuesta.status(disponible ? 200 : 503).json({
      estado: disponible ? "disponible" : "degradado",
      baseDatos,
      tiempoActivoSegundos: Math.round(process.uptime()),
      fecha: new Date().toISOString(),
    });
  });
  if (!configuracion.produccion) {
    const especificacion = crearEspecificacionOpenApi();
    aplicacion.get("/api/documentacion/openapi.json", (_solicitud, respuesta) => {
      respuesta.json(especificacion);
    });
    aplicacion.use(
      "/api/documentacion",
      cabecerasDocumentacion(),
      swaggerUi.serve,
      swaggerUi.setup(especificacion, {
        customSiteTitle: "API de App Tracking de Paquetes",
        swaggerOptions: { withCredentials: true },
      }),
    );
  }

  aplicacion.post("/api/sesion/iniciar", autenticacion.iniciar);
  aplicacion.get("/api/sesion/actual", requiereSesionConCambioPendiente, autenticacion.actual);
  aplicacion.post("/api/sesion/cerrar", requiereSesionConCambioPendiente, autenticacion.cerrar);
  aplicacion.post("/api/sesion/contrasena", requiereSesionConCambioPendiente, autenticacion.cambiarContrasena);
  aplicacion.get("/api/auditoria", requiereSesion, controladorUsuarios.listarAuditoria);
  aplicacion.post("/api/usuarios", requiereSesion, controladorUsuarios.crear);
  aplicacion.get("/api/usuarios", requiereSesion, controladorUsuarios.listar);
  aplicacion.patch(
    "/api/usuarios/:usuarioId",
    requiereSesion,
    controladorUsuarios.actualizar,
  );
  if (controladorSucursales) {
    aplicacion.get(
      "/api/ubicaciones",
      requiereSesion,
      controladorSucursales.listarUbicaciones,
    );
    aplicacion.get(
      "/api/sucursales",
      requiereSesion,
      controladorSucursales.listar,
    );
    aplicacion.post(
      "/api/sucursales",
      requiereSesion,
      controladorSucursales.crear,
    );
    aplicacion.patch(
      "/api/sucursales/:sucursalId",
      requiereSesion,
      controladorSucursales.actualizar,
    );
  }
  if (controladorEnvios) {
    aplicacion.get("/api/envios/guia/:numeroGuia/historial", requiereSesion, controladorEnvios.consultarHistorial);
    aplicacion.get("/api/envios/guia/:numeroGuia", requiereSesion, controladorEnvios.consultar);
    aplicacion.get("/api/envios", requiereSesion, controladorEnvios.listar);
    aplicacion.post("/api/envios", requiereSesion, controladorEnvios.crear);
    aplicacion.patch("/api/envios/:envioId", requiereSesion, controladorEnvios.actualizar);
    aplicacion.delete("/api/envios/:envioId", requiereSesion, controladorEnvios.eliminar);
    aplicacion.post("/api/envios/:envioId/anular", requiereSesion, controladorEnvios.anular);
    aplicacion.get("/api/recepciones", requiereSesion, controladorEnvios.listarRecepciones);
    aplicacion.get("/api/recepciones/despachos", requiereSesion, controladorEnvios.listarRecepcionesDespachos);
    aplicacion.post("/api/recepciones/despachos/lote", requiereSesion, controladorEnvios.registrarRecepcionesDespachos);
    aplicacion.get("/api/recepciones/envios", requiereSesion, controladorEnvios.listarDisponiblesParaRecepcion);
    aplicacion.get("/api/seguimiento/recibidos", requiereSesion, controladorEnvios.listarRecibidos);
    aplicacion.get("/api/recepciones/usuarios", requiereSesion, controladorEnvios.usuariosActivos);
    aplicacion.post("/api/recepciones", requiereSesion, controladorEnvios.registrarRecepcion);
    aplicacion.post("/api/recepciones/lote", requiereSesion, controladorEnvios.registrarRecepciones);
  }
  if (controladorDespachos) {
    aplicacion.get("/api/despachos/guia/:numeroGuia", requiereSesion, controladorDespachos.consultar);
    aplicacion.get("/api/seguimiento/despachos/recibidos", requiereSesion, controladorDespachos.listarRecibidos);
    aplicacion.get("/api/recepciones/despachos/disponibles", requiereSesion, controladorDespachos.listarDisponiblesParaRecepcion);
    aplicacion.get("/api/despachos", requiereSesion, controladorDespachos.listar);
    aplicacion.get("/api/despachos/paquetes", requiereSesion, controladorDespachos.listarPaquetesDisponibles);
    aplicacion.post("/api/despachos", requiereSesion, controladorDespachos.crear);
  }
  aplicacion.use(crearManejadorErrores(escribirBitacora));
  return aplicacion;
}

import type { Request, Response } from "express";
import type { ServicioEnvios } from "../servicios/envios.servicio.js";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";
import { actualizacionEnvioEsquema, anulacionPaqueteEsquema, datosEnvioEsquema, recepcionEnvioEsquema, recepcionLoteEsquema, recepcionDespachosEsquema } from "../validaciones/envio.validacion.js";

const obtenerEnvioId = (solicitud: Request): number => {
  const envioId = Number(solicitud.params["envioId"]);
  if (!Number.isInteger(envioId) || envioId < 1)
    throw new ErrorAplicacion(400, "ENVIO_INVALIDO", "El identificador del paquete no es válido");
  return envioId;
};
const obtenerGuia = (solicitud: Request): string => {
  const parametro = solicitud.params["numeroGuia"];
  return Array.isArray(parametro) ? parametro[0] ?? "" : parametro ?? "";
};

export class ControladorEnvios {
  constructor(private readonly envios: ServicioEnvios) {}

  listar = async (solicitud: Request, respuesta: Response): Promise<void> => {
    respuesta.json(await this.envios.listar(solicitud.identidad!));
  };

  crear = async (solicitud: Request, respuesta: Response): Promise<void> => {
    const datos = datosEnvioEsquema.parse(solicitud.body);
    respuesta.status(201).json(await this.envios.crear(solicitud.identidad!, datos));
  };

  consultar = async (solicitud: Request, respuesta: Response): Promise<void> => {
    respuesta.json(await this.envios.consultar(obtenerGuia(solicitud)));
  };

  consultarHistorial = async (solicitud: Request, respuesta: Response): Promise<void> => {
    respuesta.json(await this.envios.consultarHistorial(obtenerGuia(solicitud)));
  };

  actualizar = async (solicitud: Request, respuesta: Response): Promise<void> => {
    const envioId = obtenerEnvioId(solicitud);
    const datos = actualizacionEnvioEsquema.parse(solicitud.body);
    respuesta.json(await this.envios.actualizar(solicitud.identidad!, envioId, datos));
  };

  eliminar = async (solicitud: Request, respuesta: Response): Promise<void> => {
    const envioId = obtenerEnvioId(solicitud);
    await this.envios.eliminar(solicitud.identidad!, envioId);
    respuesta.status(204).end();
  };

  anular = async (solicitud: Request, respuesta: Response): Promise<void> => {
    const envioId = obtenerEnvioId(solicitud);
    const { motivo } = anulacionPaqueteEsquema.parse(solicitud.body);
    respuesta.json(await this.envios.anular(solicitud.identidad!, envioId, motivo));
  };
  listarRecepcionesDespachos = async (s: Request, r: Response) => { r.json(await this.envios.listarRecepcionesDespachos(s.identidad!)); };
  registrarRecepcionesDespachos = async (s: Request, r: Response) => {
    const datos = recepcionDespachosEsquema.parse(s.body);
    r.status(201).json(await this.envios.registrarRecepcionesDespachos(datos.despachoIds, s.identidad!.usuarioId));
  };
  listarRecepciones = async (s:Request,r:Response) => { r.json(await this.envios.listarRecepciones(s.identidad!)); };
  listarDisponiblesParaRecepcion = async (s:Request,r:Response) => { r.json(await this.envios.listarDisponiblesParaRecepcion(s.identidad!.usuarioId)); };
  listarRecibidos = async (s:Request,r:Response) => { r.json(await this.envios.listarRecibidos(s.identidad!.usuarioId)); };
  usuariosActivos = async (s:Request,r:Response) => { r.json(await this.envios.usuariosActivos(s.identidad!)); };
  registrarRecepcion = async (s:Request,r:Response) => { const datos=recepcionEnvioEsquema.parse(s.body); r.status(201).json(await this.envios.registrarRecepcion({ ...datos, usuarioRecibeId: s.identidad!.usuarioId })); };
  registrarRecepciones = async (s:Request,r:Response) => { const datos=recepcionLoteEsquema.parse(s.body);r.status(201).json(await this.envios.registrarRecepciones(datos.envioIds,s.identidad!.usuarioId)); };
}

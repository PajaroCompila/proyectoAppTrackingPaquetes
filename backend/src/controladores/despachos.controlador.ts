import type { Request, Response } from 'express';
import { z } from 'zod';
import type { RepositorioDespachosSql } from '../repositorios/despachos.repositorio.js';
import { ErrorAplicacion } from '../utilidades/errorAplicacion.js';

export const despachoEsquema = z.object({
  puntoDestinoId: z.number().int().positive(),
  envioIds: z.array(z.number().int().positive()).min(1).max(100),
});

export class ControladorDespachos {
  constructor(private readonly repositorio: RepositorioDespachosSql) {}

  listar = async (solicitud: Request, respuesta: Response) => {
    respuesta.json(await this.repositorio.listar(solicitud.identidad!));
  };

  consultar = async (solicitud: Request, respuesta: Response) => {
    const guia = String(solicitud.params.numeroGuia ?? '').trim().toUpperCase();
    if (!/^EN-\d{4}-\d{6,10}$/.test(guia)) throw new ErrorAplicacion(400, 'GUIA_INVALIDA', 'Ingresa la guia completa del envio');
    const despacho = await this.repositorio.consultar(guia);
    if (!despacho) throw new ErrorAplicacion(404, 'GUIA_NO_ENCONTRADA', 'No encontramos un envio con esa guia');
    respuesta.json(despacho);
  };

  listarRecibidos = async (solicitud: Request, respuesta: Response) => {
    respuesta.json(await this.repositorio.listarRecibidos(solicitud.identidad!.usuarioId));
  };

  listarDisponiblesParaRecepcion = async (solicitud: Request, respuesta: Response) => {
    respuesta.json(await this.repositorio.listarDisponiblesParaRecepcion(solicitud.identidad!.usuarioId));
  };

  listarPaquetesDisponibles = async (solicitud: Request, respuesta: Response) => {
    respuesta.json(await this.repositorio.listarPaquetesDisponibles(solicitud.identidad!));
  };

  crear = async (solicitud: Request, respuesta: Response) => {
    const datos = despachoEsquema.parse(solicitud.body);
    const creado = await this.repositorio.crear(solicitud.identidad!, datos);
    if (!creado) {
      throw new ErrorAplicacion(400, 'DESPACHO_INVALIDO', 'Verifica las guías y la sucursal de destino');
    }
    respuesta.status(201).json(creado);
  };
}

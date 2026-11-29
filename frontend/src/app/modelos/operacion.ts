import type { Despacho, DespachoRecibido } from './despacho';
import type { PaqueteConSeguimiento, EnvioRecibido, EstadoEnvio } from './envio';

export type TipoOperacion = 'paquetes' | 'envios';
export interface RegistroOperacion {
  id: number;
  clave: string;
  numeroGuia: string;
  puntoOrigen: string | null;
  puntoDestino: string | null;
  nombreUsuario: string;
  enPosesion: string;
  descripcion: string;
  cantidadPaquetes: number;
  estadoActual: EstadoEnvio;
  fechaCreacion: string;
  fechaRecepcion: string | null;
}

export function registroPaquete(paquete: PaqueteConSeguimiento | EnvioRecibido): RegistroOperacion {
  return { ...paquete, id: paquete.envioId,
    clave: 'recepcionId' in paquete ? `recepcion-${paquete.recepcionId}` : `paquete-${paquete.envioId}`,
    fechaRecepcion: 'fechaRecepcion' in paquete ? paquete.fechaRecepcion : null };
}

export function registroDespacho(envio: Despacho | DespachoRecibido): RegistroOperacion {
  return { ...envio, id: envio.despachoId, clave: `envio-${envio.despachoId}`,
    descripcion: envio.guias, estadoActual: envio.estado === 'recibido' ? 'recibido' : 'en_transito',
    fechaCreacion: envio.fechaSalida,
    fechaRecepcion: 'fechaUltimaRecepcion' in envio ? envio.fechaUltimaRecepcion : envio.fechaRecepcion };
}

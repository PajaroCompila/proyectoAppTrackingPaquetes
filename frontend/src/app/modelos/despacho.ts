import type { Envio } from './envio';

export interface Despacho {
  numeroGuia: string;
  cantidadPaquetes: number;
  cantidadGuias: number;
  despachoId: number;
  enPosesion: string;
  puntoOrigenId: number;
  puntoOrigen: string;
  puntoDestinoId: number;
  puntoDestino: string;
  usuarioDespachaId: number;
  nombreUsuario: string;
  estado: 'despachado' | 'recibido';
  fechaSalida: string;
  fechaRecepcion: string | null;
  guias: string;
}

export interface DatosDespacho {
  puntoDestinoId: number;
  envioIds: number[];
}

export type PaqueteParaDespacho = Envio;
export interface DespachoRecibido extends Despacho { fechaUltimaRecepcion: string; }

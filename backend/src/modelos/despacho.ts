export interface Despacho {
  numeroGuia: string; cantidadPaquetes: number; cantidadGuias: number;
  despachoId: number; enPosesion: string; puntoOrigenId: number; puntoOrigen: string;
  puntoDestinoId: number; puntoDestino: string; usuarioDespachaId: number; nombreUsuario: string;
  estado: 'despachado' | 'recibido'; fechaSalida: Date; fechaRecepcion: Date | null; guias: string;
}
export interface DatosDespacho { puntoDestinoId: number; envioIds: number[]; }
export interface RecepcionDespacho {
  recepcionId: number; despachoId: number; numeroGuia: string; usuarioRecibeId: number;
  nombreUsuario: string; entregaFinal: boolean; cantidadPaquetes: number; fechaRecepcion: Date;
}
export interface DespachoRecibido extends Despacho { fechaUltimaRecepcion: Date; }

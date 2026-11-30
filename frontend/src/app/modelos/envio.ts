import type { Sucursal } from './sucursal';

export type EstadoEnvio = 'registrado' | 'en_transito' | 'recibido' | 'cancelado';
export interface Envio {
  envioId: number;
  numeroGuia: string;
  usuarioQueRegistraId: number;
  nombreUsuario: string;
  usuarioEnPosesionId: number;
  enPosesion: string;
  nombreRemitente: string;
  telefonoRemitente: string;
  nombreDestinatario: string;
  telefonoDestinatario: string;
  descripcion: string;
  cantidadPaquetes: number;
  estadoActual: EstadoEnvio;
  fechaCreacion: string;
}
export interface PaqueteConSeguimiento extends Envio {
  puntoOrigen: string | null;
  puntoDestino: string | null;
}
export interface EnvioRecibido extends PaqueteConSeguimiento { recepcionId: number; fechaRecepcion: string; entregaFinal: boolean; }
export type DatosEnvio = Omit<
  Envio,
  'envioId' | 'numeroGuia' | 'usuarioQueRegistraId' | 'usuarioEnPosesionId' | 'enPosesion' | 'nombreUsuario' | 'estadoActual' | 'fechaCreacion'
>;
export type ActualizacionEnvio = DatosEnvio & { estadoActual?: EstadoEnvio };
export type SeguimientoEnvio = Pick<
  PaqueteConSeguimiento,
  'enPosesion' | 'numeroGuia' | 'puntoOrigen' | 'puntoDestino' | 'descripcion' | 'cantidadPaquetes' | 'estadoActual' | 'fechaCreacion'
>;
export type TipoMovimiento = 'registro' | 'envio' | 'custodia_previa_envio' | 'recepcion_en_transito' | 'entrega_final' | 'anulacion';
export interface MovimientoPaquete {
  ordenEvento: number;
  tipo: TipoMovimiento;
  fecha: string;
  responsable: string;
  rolResponsable: string;
  sucursalResponsable: string;
  guiaEnvio: string | null;
  puntoOrigen: string | null;
  puntoDestino: string | null;
  detalle: string | null;
}
export interface HistorialPaquete {
  paquete: SeguimientoEnvio;
  movimientos: MovimientoPaquete[];
}
export type SucursalEnvio = Pick<Sucursal, 'sucursalId' | 'nombre' | 'codigo'>;

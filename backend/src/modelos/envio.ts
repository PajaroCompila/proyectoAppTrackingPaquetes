import type { IdentidadAutenticada } from "./usuario.js";

export type EstadoEnvio = "registrado" | "en_transito" | "recibido" | "cancelado";

export interface RecepcionEnvio { recepcionId: number; envioId: number; numeroGuia: string; usuarioRecibeId: number; nombreUsuario: string; entregaFinal: boolean; fechaRecepcion: Date; }
export interface EnvioRecibido extends PaqueteConSeguimiento { recepcionId: number; fechaRecepcion: Date; entregaFinal: boolean; }
export interface DatosRecepcion { envioId: number; usuarioRecibeId: number; }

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
  fechaCreacion: Date;
}

export interface PaqueteConSeguimiento extends Envio {
  puntoOrigen: string | null;
  puntoDestino: string | null;
}
export type DatosEnvio = Omit<Envio, "envioId" | "numeroGuia" | "usuarioQueRegistraId" | "usuarioEnPosesionId" | "enPosesion" | "nombreUsuario" | "estadoActual" | "fechaCreacion">;
export type ActualizacionEnvio = DatosEnvio & { estadoActual: EstadoEnvio };
export type SeguimientoEnvio = Pick<
  PaqueteConSeguimiento,
  "usuarioEnPosesionId" | "enPosesion" | "numeroGuia" | "puntoOrigen" | "puntoDestino" | "descripcion" | "cantidadPaquetes" | "estadoActual" | "fechaCreacion"
>;
export type AlcanceEnvios = IdentidadAutenticada;

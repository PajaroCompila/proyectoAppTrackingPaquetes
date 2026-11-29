import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import type { PaqueteConSeguimiento as Envio } from '../modelos/envio';
import type { Despacho } from '../modelos/despacho';
export interface RecepcionDespacho extends Omit<Recepcion, 'envioId'> { despachoId: number; cantidadPaquetes: number; }
export interface UsuarioReceptor {
  usuarioId: number;
  nombreUsuario: string;
}
export interface Recepcion {
  recepcionId: number;
  envioId: number;
  numeroGuia: string;
  usuarioRecibeId: number;
  nombreUsuario: string;
  entregaFinal: boolean;
  fechaRecepcion: string;
}
@Injectable({ providedIn: 'root' })
export class ServicioRecepciones {
  private url = 'http://localhost:3000/api/recepciones';
  private opciones = { withCredentials: true };
  constructor(private http: HttpClient) {}
  listar() {
    return this.http.get<Recepcion[]>(this.url, this.opciones);
  }
  usuarios() {
    return this.http.get<UsuarioReceptor[]>(`${this.url}/usuarios`, this.opciones);
  }
  enviosDisponibles() {
    return this.http.get<Envio[]>(`${this.url}/envios`, this.opciones);
  }
  listarDespachos() {
    return this.http.get<RecepcionDespacho[]>(`${this.url}/despachos`, this.opciones);
  }
  despachosDisponibles() {
    return this.http.get<Despacho[]>(`${this.url}/despachos/disponibles`, this.opciones);
  }
  crearLoteDespachos(datos: { despachoIds: number[] }) {
    return this.http.post<RecepcionDespacho[]>(`${this.url}/despachos/lote`, datos, this.opciones);
  }
  crear(datos: { envioId: number }) {
    return this.http.post<Recepcion>(this.url, datos, this.opciones);
  }
  crearLote(datos: { envioIds: number[] }) {
    return this.http.post<Recepcion[]>(`${this.url}/lote`, datos, this.opciones);
  }
}

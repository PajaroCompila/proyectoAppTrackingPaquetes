import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import type { ActualizacionEnvio, DatosEnvio, PaqueteConSeguimiento, Envio, EnvioRecibido, HistorialPaquete, SeguimientoEnvio } from '../modelos/envio';

@Injectable({ providedIn: 'root' })
export class ServicioEnvios {
  private readonly url = 'http://localhost:3000/api/envios';
  private readonly opciones = {
    withCredentials: true,
  };
  constructor(private readonly http: HttpClient) {}
  listar() {
    return this.http.get<PaqueteConSeguimiento[]>(this.url, this.opciones);
  }
  listarRecibidos() {
    return this.http.get<EnvioRecibido[]>('http://localhost:3000/api/seguimiento/recibidos', this.opciones);
  }
  consultar(numeroGuia: string) {
    return this.http.get<SeguimientoEnvio>(`${this.url}/guia/${encodeURIComponent(numeroGuia)}`, this.opciones);
  }
  consultarHistorial(numeroGuia: string) {
    return this.http.get<HistorialPaquete>(`${this.url}/guia/${encodeURIComponent(numeroGuia)}/historial`, this.opciones);
  }
  crear(datos: DatosEnvio) {
    return this.http.post<Envio>(this.url, datos, this.opciones);
  }
  actualizar(envioId: number, datos: ActualizacionEnvio) {
    return this.http.patch<Envio>(`${this.url}/${envioId}`, datos, this.opciones);
  }
  anular(envioId: number, motivo: string) {
    return this.http.post<Envio>(`${this.url}/${envioId}/anular`, { motivo }, this.opciones);
  }
  eliminar(envioId: number) {
    return this.http.delete<void>(`${this.url}/${envioId}`, this.opciones);
  }
}

import { DatePipe } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Paginador, type EstadoPagina } from '../paginador/paginador';
import { forkJoin, map } from 'rxjs';
import type { EstadoEnvio } from '../../modelos/envio';
import type { Rol } from '../../modelos/sesion';
import { registroPaquete, registroDespacho, type RegistroOperacion, type TipoOperacion } from '../../modelos/operacion';
import { ServicioEnvios } from '../../servicios/envios.service';
import { ServicioDespachos } from '../../servicios/despachos.service';
import { CodigoBarras } from '../codigo-barras/codigo-barras';
import { PestanasOperacion } from '../pestanas-operacion/pestanas-operacion';

@Component({
  selector: 'app-seguimiento-envios',
  imports: [DatePipe, FormsModule, Paginador, CodigoBarras, PestanasOperacion],
  templateUrl: './seguimiento-envios.html',
  styleUrl: './seguimiento-envios.css',
})
export class SeguimientoEnvios {
  readonly rolUsuario = input.required<Rol>();
  readonly abrirDetalle = output<string>();
  readonly tipo = signal<TipoOperacion>('paquetes');
  readonly vista = signal<'registros' | 'recibidos'>('registros');
  readonly registros = signal<RegistroOperacion[]>([]);
  readonly recibidos = signal<RegistroOperacion[]>([]);
  readonly cargando = signal(true);
  readonly mensaje = signal('');
  readonly primerRegistro = signal(0);
  readonly registrosPorPagina = signal(10);
  readonly esAdministrador = computed(() => this.rolUsuario() === 'administrador');
  protected usuario = '';
  protected sucursal = '';
  protected guia = '';
  protected fecha = '';
  protected estado = '';
  private versionCarga = 0;

  constructor(private readonly paquetes: ServicioEnvios, private readonly envios: ServicioDespachos) {
    this.cargar();
  }

  cambiarTipo(tipo: TipoOperacion): void {
    if (tipo === this.tipo()) return;
    this.tipo.set(tipo);
    this.limpiarFiltros();
    this.cargar();
  }

  cargar(): void {
    const version = ++this.versionCarga;
    this.cargando.set(true);
    this.mensaje.set('');
    this.registros.set([]);
    this.recibidos.set([]);
    this.primerRegistro.set(0);
    const registros = this.tipo() === 'paquetes'
      ? this.paquetes.listar().pipe(map(lista => lista.map(registroPaquete)))
      : this.envios.listar().pipe(map(lista => lista.map(registroDespacho)));
    const recibidos = this.tipo() === 'paquetes'
      ? this.paquetes.listarRecibidos().pipe(map(lista => lista.map(registroPaquete)))
      : this.envios.listarRecibidos().pipe(map(lista => lista.map(registroDespacho)));
    forkJoin({ registros, recibidos }).subscribe({
      next: resultado => {
        if (version !== this.versionCarga) return;
        this.registros.set(resultado.registros);
        this.recibidos.set(resultado.recibidos);
        this.cargando.set(false);
      },
      error: () => {
        if (version !== this.versionCarga) return;
        this.mensaje.set('No fue posible cargar el seguimiento.');
        this.cargando.set(false);
      },
    });
  }

  protected filtrados(): RegistroOperacion[] {
    const usuario = this.usuario.trim().toLocaleLowerCase('es-HN');
    const sucursal = this.sucursal.trim().toLocaleLowerCase('es-HN');
    const guia = this.guia.trim().toUpperCase();
    return (this.vista() === 'registros' ? this.registros() : this.recibidos()).filter(registro =>
      (!usuario || registro.nombreUsuario.toLocaleLowerCase('es-HN').includes(usuario)) &&
      (!sucursal || `${registro.puntoOrigen ?? ''} ${registro.puntoDestino ?? ''}`.toLocaleLowerCase('es-HN').includes(sucursal)) &&
      (!guia || registro.numeroGuia.includes(guia)) &&
      (!this.fecha || (this.vista() === 'recibidos' ? registro.fechaRecepcion : registro.fechaCreacion)?.slice(0, 10) === this.fecha) &&
      (!this.estado || registro.estadoActual === this.estado),
    );
  }

  protected paginados(registros: RegistroOperacion[]): RegistroOperacion[] {
    const primero = this.primerRegistro() < registros.length ? this.primerRegistro() : 0;
    return registros.slice(primero, primero + this.registrosPorPagina());
  }

  protected cambiarPagina(estado: EstadoPagina): void {
    this.primerRegistro.set(estado.primerRegistro);
    this.registrosPorPagina.set(estado.registrosPorPagina);
  }

  protected limpiarFiltros(): void {
    this.primerRegistro.set(0);
    this.usuario = ''; this.sucursal = ''; this.guia = ''; this.fecha = ''; this.estado = '';
  }

  protected nombreEstado(estado: EstadoEnvio): string {
    return { registrado: 'Registrado', en_transito: 'En tránsito', recibido: 'Recibido', cancelado: 'Cancelado' }[estado];
  }
}

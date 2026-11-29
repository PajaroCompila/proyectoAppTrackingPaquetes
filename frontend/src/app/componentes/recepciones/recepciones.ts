import { Component, computed, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, map } from 'rxjs';
import { registroPaquete, registroDespacho, type RegistroOperacion, type TipoOperacion } from '../../modelos/operacion';
import { type Recepcion, type RecepcionDespacho, ServicioRecepciones } from '../../servicios/recepciones.service';
import { ServicioSesion } from '../../servicios/sesion.service';
import { CodigoBarras } from '../codigo-barras/codigo-barras';
import { PestanasOperacion } from '../pestanas-operacion/pestanas-operacion';

@Component({
  selector: 'app-recepciones',
  imports: [FormsModule, DatePipe, CodigoBarras, PestanasOperacion],
  templateUrl: './recepciones.html',
  styleUrl: './recepciones.css',
})
export class Recepciones {
  readonly tipo = signal<TipoOperacion>('paquetes');
  readonly disponibles = signal<RegistroOperacion[]>([]);
  readonly recepciones = signal<(Recepcion | RecepcionDespacho)[]>([]);
  readonly mensaje = signal('');
  readonly errorCarga = signal('');
  readonly cargando = signal(true);
  readonly guiaActiva = signal(false);
  readonly enviando = signal(false);
  readonly selecciones = signal<Record<TipoOperacion, RegistroOperacion[]>>({ paquetes: [], envios: [] });
  readonly seleccionados = computed(() => this.selecciones()[this.tipo()]);
  readonly nombreUsuarioActual = computed(() => this.sesion.usuario()?.nombreCompleto ?? this.sesion.usuario()?.nombreUsuario ?? '');
  guiaEscrita = '';
  private versionCarga = 0;

  constructor(private readonly servicio: ServicioRecepciones, private readonly sesion: ServicioSesion) {
    this.cargar();
  }

  cambiarTipo(tipo: TipoOperacion): void {
    if (this.enviando() || tipo === this.tipo()) return;
    this.tipo.set(tipo);
    this.guiaEscrita = '';
    this.guiaActiva.set(false);
    this.mensaje.set('');
    this.cargar();
  }

  cargar(): void {
    const version = ++this.versionCarga;
    this.cargando.set(true);
    this.errorCarga.set('');
    this.disponibles.set([]);
    this.recepciones.set([]);
    const disponibles = this.tipo() === 'paquetes'
      ? this.servicio.enviosDisponibles().pipe(map(lista => lista.map(registroPaquete)))
      : this.servicio.despachosDisponibles().pipe(map(lista => lista.map(registroDespacho)));
    const recepciones = this.tipo() === 'paquetes'
      ? this.servicio.listar().pipe(map(lista => lista as (Recepcion | RecepcionDespacho)[]))
      : this.servicio.listarDespachos().pipe(map(lista => lista as (Recepcion | RecepcionDespacho)[]));
    forkJoin({ disponibles, recepciones }).subscribe({
      next: resultado => {
        if (version !== this.versionCarga) return;
        this.disponibles.set(resultado.disponibles);
        this.recepciones.set(resultado.recepciones);
        this.cargando.set(false);
      },
      error: () => {
        if (version !== this.versionCarga) return;
        this.cargando.set(false);
        this.errorCarga.set('No fue posible cargar las recepciones.');
      },
    });
  }

  filtrados(): RegistroOperacion[] {
    const texto = this.guiaEscrita.trim().toUpperCase();
    return this.disponibles().filter(r => !texto || r.numeroGuia.includes(texto)).slice(0, 8);
  }

  seleccionar(registro: RegistroOperacion): void {
    this.guiaEscrita = registro.numeroGuia;
    this.guiaActiva.set(false);
    this.agregarGuia();
  }

  agregarGuia(): void {
    const guia = this.guiaEscrita.trim().toUpperCase();
    if (!guia) return;
    const coincidencias = this.disponibles().filter(r => r.numeroGuia === guia || (/^\d{6}$/.test(guia) && r.numeroGuia.endsWith(guia)));
    if (coincidencias.length !== 1) {
      this.mensaje.set(coincidencias.length > 1 ? 'Hay varias coincidencias. Ingresa la guía completa.' : 'La guía no está disponible en esta pestaña.');
      return;
    }
    const registro = coincidencias[0]!;
    if (!this.seleccionados().some(r => r.id === registro.id)) {
      this.selecciones.update(actual => ({ ...actual, [this.tipo()]: [...actual[this.tipo()], registro] }));
    }
    this.guiaEscrita = '';
    this.guiaActiva.set(false);
    this.mensaje.set('');
  }

  quitar(id: number): void {
    this.selecciones.update(actual => ({ ...actual, [this.tipo()]: actual[this.tipo()].filter(r => r.id !== id) }));
  }

  guardar(): void {
    if (this.enviando() || this.cargando() || this.errorCarga()) return;
    if (this.guiaEscrita.trim()) { this.agregarGuia(); if (this.guiaEscrita.trim()) return; }
    if (!this.seleccionados().length || this.seleccionados().length > 100) {
      this.mensaje.set('Agrega entre 1 y 100 guías.');
      return;
    }
    this.enviando.set(true);
    this.mensaje.set('');
    const tipo = this.tipo();
    const ids = this.seleccionados().map(r => r.id);
    const operacion = tipo === 'paquetes'
      ? this.servicio.crearLote({ envioIds: ids }).pipe(map(lista => lista.length))
      : this.servicio.crearLoteDespachos({ despachoIds: ids }).pipe(map(lista => lista.length));
    operacion.subscribe({
      next: cantidad => {
        this.selecciones.update(actual => ({ ...actual, [tipo]: [] }));
        this.enviando.set(false);
        this.mensaje.set(`${cantidad} ${cantidad === 1 ? 'recepción registrada' : 'recepciones registradas'}.`);
        this.cargar();
      },
      error: error => {
        this.enviando.set(false);
        this.mensaje.set(error.error?.mensaje || 'No fue posible registrar las recepciones.');
      },
    });
  }
}

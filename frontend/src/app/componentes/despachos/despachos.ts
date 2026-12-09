import { DatePipe } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { CodigoBarras } from '../codigo-barras/codigo-barras';
import { forkJoin } from 'rxjs';
import type { Despacho, PaqueteParaDespacho } from '../../modelos/despacho';
import type { Sucursal } from '../../modelos/sucursal';
import { ServicioDespachos } from '../../servicios/despachos.service';
import { ServicioSucursales } from '../../servicios/sucursales.service';

@Component({
  selector: 'app-despachos',
  imports: [ReactiveFormsModule, DatePipe, SelectModule, CodigoBarras],
  templateUrl: './despachos.html',
  styleUrl: './despachos.css',
})
export class Despachos {
  readonly nombreUsuario = input('');
  readonly sucursalIdUsuario = input.required<number>();
  readonly despachos = signal<Despacho[]>([]);
  readonly paquetesDisponibles = signal<PaqueteParaDespacho[]>([]);
  readonly sucursales = signal<Sucursal[]>([]);
  readonly paquetesSeleccionados = signal<PaqueteParaDespacho[]>([]);
  readonly mensaje = signal('');
  readonly guardando = signal(false);
  readonly cargando = signal(true);
  readonly errorCarga = signal('');
  readonly destinos = computed(() => this.sucursales().filter(s => s.activo && s.sucursalId !== this.sucursalIdUsuario()));
  readonly origen = computed(() =>
    this.sucursales().find((sucursal) => sucursal.sucursalId === this.sucursalIdUsuario()),
  );
  readonly formulario = new FormGroup({
    puntoDestinoId: new FormControl<number | null>(null, Validators.required),
    numeroGuia: new FormControl(''),
  });

  constructor(
    private readonly servicio: ServicioDespachos,
    private readonly servicioSucursales: ServicioSucursales,
  ) {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.errorCarga.set('');
    forkJoin({
      despachos: this.servicio.listar(),
      paquetes: this.servicio.listarPaquetesDisponibles(),
      sucursales: this.servicioSucursales.listar(),
    }).subscribe({
      next: ({ despachos, paquetes, sucursales }) => {
        this.despachos.set(despachos);
        this.paquetesDisponibles.set(paquetes);
        this.sucursales.set(sucursales.filter((sucursal) => sucursal.activo));
        this.cargando.set(false);
      },
      error: (error) => {
        this.cargando.set(false);
        this.errorCarga.set(error.status === 0
          ? 'No hay conexión con el servidor. No se pueden cargar ni registrar envíos.'
          : error.status === 401
            ? 'Tu sesión venció o ya no está activa. Vuelve a iniciar sesión.'
            : 'No fue posible cargar los envíos y sus paquetes. Intenta nuevamente.');
      },
    });
  }

  agregarGuia(): void {
    const valor = this.formulario.controls.numeroGuia.value?.trim().toUpperCase();
    if (!valor) return;
    const paquete = this.paquetesDisponibles().find((registro) =>
      registro.numeroGuia.toUpperCase() === valor || registro.numeroGuia.endsWith(valor),
    );
    if (!paquete) {
      this.mensaje.set('La guía no está disponible para despacho.');
      return;
    }
    if (this.paquetesSeleccionados().some((registro) => registro.envioId === paquete.envioId)) {
      this.formulario.controls.numeroGuia.reset('');
      return;
    }
    this.paquetesSeleccionados.update((paquetes) => [...paquetes, paquete]);
    this.formulario.controls.numeroGuia.reset('');
    this.mensaje.set('');
  }

  estaSeleccionado(envioId: number): boolean {
    return this.paquetesSeleccionados().some(p => p.envioId === envioId);
  }

  alternarPaquete(paquete: PaqueteParaDespacho): void {
    if (this.estaSeleccionado(paquete.envioId)) this.quitarPaquete(paquete.envioId);
    else this.paquetesSeleccionados.update(paquetes => [...paquetes, paquete]);
  }

  quitarPaquete(envioId: number): void {
    this.paquetesSeleccionados.update((paquetes) => paquetes.filter((paquete) => paquete.envioId !== envioId));
  }

  guardar(): void {
    if (this.guardando() || this.cargando() || this.errorCarga()) return;
    this.mensaje.set('');
    if (this.formulario.controls.numeroGuia.value?.trim()) {
      this.agregarGuia();
      if (this.formulario.controls.numeroGuia.value?.trim()) return;
    }
    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      if (this.formulario.controls.puntoDestinoId.invalid) this.mensaje.set('Selecciona la sucursal de destino.');
      return;
    }
    if (this.paquetesSeleccionados().length === 0) {
      this.mensaje.set('Selecciona al menos un paquete disponible para registrar el envío.');
      return;
    }
    if (this.paquetesSeleccionados().length > 100) {
      this.mensaje.set('Un envío puede contener hasta 100 guías.');
      return;
    }
    const puntoDestinoId = this.formulario.controls.puntoDestinoId.value!;
    this.guardando.set(true);
    this.mensaje.set('');
    this.servicio.crear({
      puntoDestinoId,
      envioIds: this.paquetesSeleccionados().map((paquete) => paquete.envioId),
    }).subscribe({
      next: (despacho) => {
        this.despachos.update((despachos) => [despacho, ...despachos]);
        this.formulario.reset();
        this.paquetesSeleccionados.set([]);
        this.guardando.set(false);
        this.mensaje.set('Envío registrado.');
        this.cargar();
      },
      error: (error) => {
        this.guardando.set(false);
        this.mensaje.set(error.error?.mensaje || 'No fue posible registrar el envío. Revisa las guías seleccionadas.');
      },
    });
  }
}

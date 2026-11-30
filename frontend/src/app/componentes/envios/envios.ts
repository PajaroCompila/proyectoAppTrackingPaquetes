import { CommonModule } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Paginador, type EstadoPagina } from '../paginador/paginador';
import { ServicioSesion } from '../../servicios/sesion.service';
import type { ActualizacionEnvio, DatosEnvio, Envio, EstadoEnvio } from '../../modelos/envio';
import { ServicioEnvios } from '../../servicios/envios.service';
import { CodigoBarras } from '../codigo-barras/codigo-barras';
import JsBarcode from 'jsbarcode';

@Component({
  selector: 'app-envios',
  imports: [CommonModule, ReactiveFormsModule, ButtonModule, InputTextModule, Paginador, CodigoBarras],
  templateUrl: './envios.html',
  styleUrl: './envios.css',
})
export class Envios {
  readonly puedeCrear = input(false);
  readonly envios = signal<Envio[]>([]);
  readonly guardando = signal(false);
  readonly cargando = signal(true);
  readonly mensaje = signal('');
  readonly envioEnEdicion = signal<Envio | null>(null);
  readonly primerRegistro = signal(0);
  readonly registrosPorPagina = signal(10);
  readonly enviosPagina = computed(() => this.envios().slice(this.primerRegistro(), this.primerRegistro() + this.registrosPorPagina()));
  readonly mensajesValidacion: Record<string, string> = {
    nombreRemitente: 'Ingresa el nombre del remitente (máximo 120 caracteres).',
    telefonoRemitente: 'Ingresa el teléfono del remitente (máximo 30 caracteres).',
    nombreDestinatario: 'Ingresa el nombre del destinatario (máximo 120 caracteres).',
    telefonoDestinatario: 'Ingresa el teléfono del destinatario (máximo 30 caracteres).',
    descripcion: 'Describe el contenido (máximo 250 caracteres).',
    cantidadPaquetes: 'La cantidad debe estar entre 1 y 1000.',
  };
  readonly formulario = new FormGroup({
    nombreRemitente: new FormControl('', [Validators.required, Validators.maxLength(120)]),
    telefonoRemitente: new FormControl('', [Validators.required, Validators.maxLength(30)]),
    nombreDestinatario: new FormControl('', [Validators.required, Validators.maxLength(120)]),
    telefonoDestinatario: new FormControl('', [Validators.required, Validators.maxLength(30)]),
    descripcion: new FormControl('', [Validators.required, Validators.maxLength(250)]),
    cantidadPaquetes: new FormControl(1, [Validators.required, Validators.min(1), Validators.max(1000)]),
    estadoActual: new FormControl<EstadoEnvio>('registrado', { nonNullable: true }),
  });

  constructor(private readonly servicio: ServicioEnvios, private readonly sesion: ServicioSesion) {
    this.cargar();
  }

  campoInvalido(nombre: keyof Envios['formulario']['controls']): boolean {
    const control = this.formulario.controls[nombre];
    return control.invalid && control.touched;
  }

  nombreEstado(estado: EstadoEnvio): string {
    const estados: Record<EstadoEnvio, string> = {
      registrado: 'Registrado',
      en_transito: 'En tránsito',
      recibido: 'Recibido',
      cancelado: 'Cancelado',
    };
    return estados[estado] ?? estado;
  }

  cambiarPagina(estado: EstadoPagina): void {
    this.primerRegistro.set(estado.primerRegistro);
    this.registrosPorPagina.set(estado.registrosPorPagina);
  }

  puedeAnular(envio: Envio): boolean {
    const usuario = this.sesion.usuario();
    if (!usuario || !['registrado', 'en_transito'].includes(envio.estadoActual)) return false;
    if (usuario.rol !== 'usuario') return true;
    return envio.usuarioQueRegistraId === usuario.usuarioId && envio.usuarioEnPosesionId === usuario.usuarioId;
  }

  anular(envio: Envio): void {
    const motivo = window.prompt(`Motivo de la anulación del paquete ${envio.numeroGuia} (mínimo 5 caracteres):`)?.trim();
    if (!motivo) return;
    if (motivo.length < 5) {
      this.mensaje.set('El motivo de la anulación debe tener al menos 5 caracteres');
      return;
    }
    this.servicio.anular(envio.envioId, motivo).subscribe({
      next: (anulado) => {
        this.envios.update((envios) => envios.map((registro) => registro.envioId === anulado.envioId ? { ...registro, ...anulado } : registro));
        if (this.envioEnEdicion()?.envioId === envio.envioId) this.cancelarEdicion();
        this.mensaje.set(`Paquete ${envio.numeroGuia} anulado`);
      },
      error: (error) => this.mensaje.set(error.error?.mensaje || 'No fue posible anular el paquete'),
    });
  }

  puedeEditar(envio: Envio): boolean {
    return envio.usuarioQueRegistraId === this.sesion.usuario()?.usuarioId && envio.estadoActual === 'registrado';
  }

  cargar(): void {
    this.servicio.listar().subscribe({
      next: (resultado) => { this.envios.set(resultado); this.primerRegistro.set(0); this.cargando.set(false); },
      error: () => { this.mensaje.set('No fue posible cargar los paquetes'); this.cargando.set(false); },
    });
  }

  guardar(): void {
    if (!this.puedeCrear() || this.formulario.invalid || this.guardando()) {
      this.formulario.markAllAsTouched();
      if (this.formulario.invalid) this.mensaje.set('Revisa los campos obligatorios marcados antes de guardar el paquete');
      return;
    }
    this.mensaje.set('');
    this.guardando.set(true);
    const datos = this.formulario.getRawValue();
    const envioActual = this.envioEnEdicion();
    const operacion = envioActual
      ? this.servicio.actualizar(envioActual.envioId, datos as ActualizacionEnvio)
      : this.servicio.crear(datos as DatosEnvio);
    operacion.subscribe({
      next: (envio) => {
        this.guardando.set(false);
        this.envios.update((envios) => envioActual
          ? envios.map((registro) => registro.envioId === envio.envioId ? envio : registro)
          : [envio, ...envios]);
        this.cancelarEdicion();
        this.mensaje.set(envioActual ? 'Paquete actualizado' : 'Paquete registrado');
      },
      error: (error) => {
        this.guardando.set(false);
        this.mensaje.set(error.error?.mensaje || 'No fue posible guardar el paquete');
      },
    });
  }

  editar(envio: Envio): void {
    if (!this.puedeEditar(envio)) return;
    this.envioEnEdicion.set(envio);
    this.mensaje.set('');
    this.formulario.setValue({
      nombreRemitente: envio.nombreRemitente,
      telefonoRemitente: envio.telefonoRemitente,
      nombreDestinatario: envio.nombreDestinatario,
      telefonoDestinatario: envio.telefonoDestinatario,
      descripcion: envio.descripcion,
      cantidadPaquetes: envio.cantidadPaquetes,
      estadoActual: envio.estadoActual,
    });
    document.querySelector('.envio-formulario')?.scrollIntoView({ behavior: 'smooth' });
  }

  cancelarEdicion(): void {
    this.envioEnEdicion.set(null);
    this.formulario.reset({ cantidadPaquetes: 1, estadoActual: 'registrado' });
  }

  eliminar(envio: Envio): void {
    if (!window.confirm(`¿Eliminar el paquete ${envio.numeroGuia}?`)) return;
    this.servicio.eliminar(envio.envioId).subscribe({
      next: () => {
        this.envios.update((envios) => envios.filter((registro) => registro.envioId !== envio.envioId));
        if (this.envioEnEdicion()?.envioId === envio.envioId) this.cancelarEdicion();
        this.mensaje.set('Paquete eliminado');
      },
      error: (error) => this.mensaje.set(error.error?.mensaje || 'No fue posible eliminar el paquete'),
    });
  }

  imprimirGuia(envio: Envio): void {
    const ventana = window.open('', '_blank', 'width=900,height=720');
    if (!ventana) {
      this.mensaje.set('El navegador bloqueó la ventana de impresión. Habilita las ventanas emergentes e intenta nuevamente.');
      return;
    }
    ventana.opener = null;
    const lienzo = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(lienzo, envio.numeroGuia, {
      format: 'CODE128', width: 2, height: 74, margin: 0, displayValue: true,
      fontSize: 17, lineColor: '#101f4f', background: '#ffffff',
    });
    const texto = (valor: unknown) => String(valor ?? '').replace(/[&<>'"]/g, caracter => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
    })[caracter]!);
    const fecha = new Intl.DateTimeFormat('es-HN', {
      dateStyle: 'long', timeStyle: 'short',
    }).format(new Date(envio.fechaCreacion));
    const estado = this.nombreEstado(envio.estadoActual);
    ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Guía ${texto(envio.numeroGuia)}</title>
      <style>
        @page{size:letter;margin:12mm}*{box-sizing:border-box}body{margin:0;color:#101d3f;font-family:Arial,sans-serif}
        .guia{border:2px solid #101f4f;border-radius:14px;padding:26px}.cabecera{display:flex;align-items:flex-start;justify-content:space-between;border-bottom:2px solid #101f4f;padding-bottom:18px}
        h1{margin:0;font-size:26px;letter-spacing:.04em}.marca{font-size:13px;font-weight:700;letter-spacing:.12em}.numero{margin-top:6px;color:#2f70d0;font-size:20px;font-weight:700}
        .codigo{display:flex;justify-content:center;padding:26px 0 20px}.codigo svg{width:min(620px,100%);height:auto}
        .datos{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid #b9c7d8}.dato{min-height:74px;padding:14px;border-bottom:1px solid #b9c7d8}.dato:nth-child(odd){border-right:1px solid #b9c7d8}.dato.completo{grid-column:1/-1;border-right:0}
        .dato span{display:block;margin-bottom:6px;color:#5b6880;font-size:11px;font-weight:700;text-transform:uppercase}.dato strong{font-size:15px}.pie{display:flex;justify-content:space-between;margin-top:20px;color:#5b6880;font-size:11px}
        @media print{.guia{break-inside:avoid}}
      </style></head><body><main class="guia">
        <header class="cabecera"><div><div class="marca">ALMACÉN PÁJARO AZUL</div><h1>Guía de paquete</h1></div><div><div class="numero">${texto(envio.numeroGuia)}</div></div></header>
        <div class="codigo">${lienzo.outerHTML}</div>
        <section class="datos">
          <div class="dato"><span>Remitente</span><strong>${texto(envio.nombreRemitente)}</strong><br>${texto(envio.telefonoRemitente)}</div>
          <div class="dato"><span>Destinatario</span><strong>${texto(envio.nombreDestinatario)}</strong><br>${texto(envio.telefonoDestinatario)}</div>
          <div class="dato completo"><span>Contenido</span><strong>${texto(envio.descripcion)}</strong></div>
          <div class="dato"><span>Cantidad</span><strong>${texto(envio.cantidadPaquetes)} ${envio.cantidadPaquetes === 1 ? 'paquete' : 'paquetes'}</strong></div>
          <div class="dato"><span>Estado</span><strong>${texto(estado)}</strong></div>
          <div class="dato"><span>Registrado por</span><strong>${texto(envio.nombreUsuario)}</strong></div>
          <div class="dato"><span>En posesión de</span><strong>${texto(envio.enPosesion)}</strong></div>
        </section>
        <footer class="pie"><span>Registro: ${texto(fecha)}</span><span>Todos los derechos reservados ©Almacén Pájaro Azul 2026.</span></footer>
      </main><script>window.addEventListener('load',()=>{window.focus();window.print()});<\/script></body></html>`);
    ventana.document.close();
  }
}

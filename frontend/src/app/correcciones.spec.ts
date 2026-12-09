import { HttpErrorResponse } from '@angular/common/http';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { CodigoBarras } from './componentes/codigo-barras/codigo-barras';
import { CambioContrasena } from './componentes/cambio-contrasena/cambio-contrasena';
import { Envios } from './componentes/envios/envios';
import { InicioSesion } from './componentes/inicio-sesion/inicio-sesion';
import { Paginador } from './componentes/paginador/paginador';
import type { Envio } from './modelos/envio';
import { ServicioEnvios } from './servicios/envios.service';
import { ServicioSesion } from './servicios/sesion.service';

const paquete = (envioId: number): Envio => ({
  envioId, numeroGuia: `PA-2026-${String(100000 + envioId)}`, usuarioQueRegistraId: 1, nombreUsuario: 'prueba',
  usuarioEnPosesionId: 1, enPosesion: 'prueba', nombreRemitente: 'Remitente', telefonoRemitente: '0000-0000',
  nombreDestinatario: 'Destinatario', telefonoDestinatario: '0000-0000', descripcion: 'Contenido',
  cantidadPaquetes: 1, estadoActual: 'registrado', fechaCreacion: '2026-11-30T12:00:00Z',
});

@Component({ selector: 'app-codigo-barras', template: '' })
class CodigoBarrasSimulado { readonly valor = input(''); }

describe('DEF-12: mensaje de credenciales incorrectas', () => {
  it('muestra el error y libera el botón sin interacción adicional', async () => {
    TestBed.configureTestingModule({
      imports: [InicioSesion],
      providers: [{ provide: ServicioSesion, useValue: {
        iniciar: () => throwError(() => new HttpErrorResponse({ status: 401, error: { mensaje: 'Credenciales inválidas' } })),
      } }],
    });
    const vista = TestBed.createComponent(InicioSesion);
    await vista.whenStable();
    vista.componentInstance.formulario.setValue({ nombreUsuario: 'prueba', contrasena: 'Incorrecta-1' });
    vista.componentInstance.ingresar();
    await vista.whenStable();
    const contenido = vista.nativeElement as HTMLElement;
    expect(contenido.querySelector('.error[role="alert"]')?.textContent).toContain('Credenciales inválidas');
    expect(vista.componentInstance.enviando()).toBe(false);
  });
});

describe('Cambio de contraseña', () => {
  let cambiarContrasena: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    cambiarContrasena = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
      imports: [CambioContrasena],
      providers: [{ provide: ServicioSesion, useValue: { cambiarContrasena } }],
    });
  });
  it('no envía si la confirmación no coincide', () => {
    const componente = TestBed.createComponent(CambioContrasena).componentInstance;
    componente.formulario.setValue({ contrasenaActual: 'Temporal-2026', contrasenaNueva: 'NuevaClave-2026', confirmacion: 'Otra-2026xx' });
    componente.guardar();
    expect(cambiarContrasena).not.toHaveBeenCalled();
  });
  it('envía la contraseña actual y la nueva cuando son válidas', () => {
    const componente = TestBed.createComponent(CambioContrasena).componentInstance;
    componente.formulario.setValue({ contrasenaActual: 'Temporal-2026', contrasenaNueva: 'NuevaClave-2026', confirmacion: 'NuevaClave-2026' });
    componente.guardar();
    expect(cambiarContrasena).toHaveBeenCalledWith('Temporal-2026', 'NuevaClave-2026');
  });
});

describe('Paquetes: validación, estados y paginación', () => {
  let crear: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    crear = vi.fn();
    TestBed.configureTestingModule({
      imports: [Envios],
      providers: [
        { provide: ServicioEnvios, useValue: { crear, listar: () => of(Array.from({ length: 23 }, (_, i) => paquete(i + 1))) } },
        { provide: ServicioSesion, useValue: { usuario: () => ({ usuarioId: 1, nombreUsuario: 'prueba', rol: 'usuario', sucursalId: 1 }) } },
      ],
    });
    TestBed.overrideComponent(Envios, { remove: { imports: [CodigoBarras] }, add: { imports: [CodigoBarrasSimulado] } });
  });
  it('DEF-17: muestra mensajes textuales por campo al enviar vacío', async () => {
    const vista = TestBed.createComponent(Envios);
    vista.componentRef.setInput('puedeCrear', true);
    await vista.whenStable();
    vista.componentInstance.guardar();
    await vista.whenStable();
    const mensajes = (vista.nativeElement as HTMLElement).querySelectorAll('.error-campo');
    expect(crear).not.toHaveBeenCalled();
    expect(mensajes.length).toBe(5);
    expect(vista.componentInstance.mensaje()).toContain('campos obligatorios');
  });
  it('DEF-20 y DEF-19: muestra el estado legible y pagina de 10 en 10', async () => {
    const vista = TestBed.createComponent(Envios);
    await vista.whenStable();
    const contenido = vista.nativeElement as HTMLElement;
    expect(contenido.querySelectorAll('.envio-item').length).toBe(10);
    expect(contenido.querySelector('.envio-item small')?.textContent).toContain('Registrado');
    expect(contenido.querySelector('nav[aria-label="Paginación"]')?.textContent).toContain('1–10 de 23');
    vista.componentInstance.cambiarPagina({ primerRegistro: 20, registrosPorPagina: 10 });
    await vista.whenStable();
    expect(contenido.querySelectorAll('.envio-item').length).toBe(3);
  });
});

describe('Paginador', () => {
  it('emite la página siguiente y reinicia al cambiar el tamaño', async () => {
    TestBed.configureTestingModule({ imports: [Paginador] });
    const vista = TestBed.createComponent(Paginador);
    vista.componentRef.setInput('totalRegistros', 35);
    const eventos: unknown[] = [];
    vista.componentInstance.cambiar.subscribe((evento) => eventos.push(evento));
    await vista.whenStable();
    (vista.nativeElement.querySelector('button[aria-label="Página siguiente"]') as HTMLButtonElement).click();
    const selector = vista.nativeElement.querySelector('select') as HTMLSelectElement;
    selector.value = '25';
    selector.dispatchEvent(new Event('change'));
    expect(eventos).toEqual([{ primerRegistro: 10, registrosPorPagina: 10 }, { primerRegistro: 0, registrosPorPagina: 25 }]);
  });
});

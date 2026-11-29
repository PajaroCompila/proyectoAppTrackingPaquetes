import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { Despachos } from './despachos';
import { ServicioDespachos } from '../../servicios/despachos.service';
import { ServicioSucursales } from '../../servicios/sucursales.service';
import type { PaqueteParaDespacho } from '../../modelos/despacho';

describe('Registro de envios', () => {
  const paquete = { envioId: 42, numeroGuia: 'PA-2026-123456' } as PaqueteParaDespacho;
  let componente: Despachos;
  let crear: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    crear = vi.fn(() => of({ despachoId: 1 }));
    TestBed.configureTestingModule({
      imports: [Despachos],
      providers: [
        { provide: ServicioDespachos, useValue: { crear, listar: () => of([]), listarPaquetesDisponibles: () => of([paquete]) } },
        { provide: ServicioSucursales, useValue: { listar: () => of([]) } },
      ],
    });
    const vista = TestBed.createComponent(Despachos);
    vista.componentRef.setInput('sucursalIdUsuario', 1);
    componente = vista.componentInstance;
    componente.formulario.patchValue({ puntoDestinoId: 2 });
    componente.alternarPaquete(paquete);
  });

  it('explica por que no registra cuando falta el destino', () => {
    componente.formulario.controls.puntoDestinoId.reset();
    componente.guardar();
    expect(crear).not.toHaveBeenCalled();
    expect(componente.mensaje()).toContain('destino');
  });



  it('registra la guia escrita sin exigir pulsar Agregar antes', () => {
    componente.quitarPaquete(paquete.envioId);
    componente.formulario.controls.numeroGuia.setValue(paquete.numeroGuia);
    componente.guardar();
    expect(crear).toHaveBeenCalledWith({ puntoDestinoId: 2, envioIds: [42] });
    expect(componente.mensaje()).toContain('registrado');
  });

  it('no omite una guia desconocida al guardar otras seleccionadas', () => {
    componente.formulario.controls.numeroGuia.setValue('PA-2026-999999');
    componente.guardar();
    expect(crear).not.toHaveBeenCalled();
    expect(componente.mensaje()).toContain('no está disponible');
  });

  it('informa la falta de conexion, impide registrar y permite reintentar', () => {
    const servicio = TestBed.inject(ServicioDespachos);
    const listado = vi.spyOn(servicio, 'listarPaquetesDisponibles').mockReturnValue(throwError(() => ({ status: 0 })));
    componente.cargar();
    componente.guardar();
    expect(crear).not.toHaveBeenCalled();
    expect(componente.errorCarga()).toContain('servidor');
    listado.mockReturnValue(of([paquete]));
    componente.cargar();
    expect(componente.errorCarga()).toBe('');
    componente.guardar();
    expect(crear).toHaveBeenCalled();
  });
});

import { Component, computed, input, output } from '@angular/core';

export interface EstadoPagina {
  primerRegistro: number;
  registrosPorPagina: number;
}

@Component({
  selector: 'app-paginador',
  template: `
    <nav class="paginador" aria-label="Paginación">
      <button type="button" aria-label="Página anterior" [disabled]="paginaActual() === 1" (click)="irA(paginaActual() - 1)">‹</button>
      <span>{{ primerVisible() }}–{{ ultimoVisible() }} de {{ totalRegistros() }}</span>
      <button type="button" aria-label="Página siguiente" [disabled]="paginaActual() === totalPaginas()" (click)="irA(paginaActual() + 1)">›</button>
      <label>
        Por página
        <select [value]="registrosPorPagina()" (change)="cambiarTamano($any($event.target).value)">
          @for (opcion of opciones; track opcion) {
            <option [value]="opcion" [selected]="opcion === registrosPorPagina()">{{ opcion }}</option>
          }
        </select>
      </label>
    </nav>
  `,
  styles: `
    .paginador { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 14px; color: #536a82; font-size: 0.75rem; }
    button { min-width: 32px; height: 32px; border: 1px solid #c9d5e1; border-radius: 8px; color: #17304e; background: rgba(255, 255, 255, 0.7); font: inherit; font-size: 1rem; cursor: pointer; }
    button:disabled { opacity: 0.45; cursor: default; }
    label { display: flex; align-items: center; gap: 6px; }
    select { height: 32px; border: 1px solid #c9d5e1; border-radius: 8px; color: #17304e; background: rgba(255, 255, 255, 0.7); font: inherit; }
  `,
})
export class Paginador {
  readonly totalRegistros = input.required<number>();
  readonly primerRegistro = input(0);
  readonly registrosPorPagina = input(10);
  readonly cambiar = output<EstadoPagina>();
  protected readonly opciones = [10, 25, 50];
  protected readonly totalPaginas = computed(() => Math.max(1, Math.ceil(this.totalRegistros() / this.registrosPorPagina())));
  protected readonly paginaActual = computed(() => Math.floor(this.primerRegistro() / this.registrosPorPagina()) + 1);
  protected readonly primerVisible = computed(() => (this.totalRegistros() === 0 ? 0 : this.primerRegistro() + 1));
  protected readonly ultimoVisible = computed(() => Math.min(this.primerRegistro() + this.registrosPorPagina(), this.totalRegistros()));

  protected irA(pagina: number): void {
    const destino = Math.min(Math.max(pagina, 1), this.totalPaginas());
    this.cambiar.emit({ primerRegistro: (destino - 1) * this.registrosPorPagina(), registrosPorPagina: this.registrosPorPagina() });
  }

  protected cambiarTamano(valor: string): void {
    this.cambiar.emit({ primerRegistro: 0, registrosPorPagina: Number(valor) || 10 });
  }
}

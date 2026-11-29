import { Component, input, output } from '@angular/core';
import type { TipoOperacion } from '../../modelos/operacion';

@Component({
  selector: 'app-pestanas-operacion',
  template: `
    <nav role="tablist" aria-label="Tipo de registro">
      <button type="button" role="tab" [id]="base()+'-paquetes'" [attr.aria-controls]="base()+'-contenido'"
        [attr.aria-selected]="valor()==='paquetes'" [tabIndex]="valor()==='paquetes' ? 0 : -1"
        [disabled]="deshabilitado()" (click)="cambiar.emit('paquetes')" (keydown)="mover($event)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9M8 5.2l8 4.6"/></svg>Paquetes
      </button>
      <button type="button" role="tab" [id]="base()+'-envios'" [attr.aria-controls]="base()+'-contenido'"
        [attr.aria-selected]="valor()==='envios'" [tabIndex]="valor()==='envios' ? 0 : -1"
        [disabled]="deshabilitado()" (click)="cambiar.emit('envios')" (keydown)="mover($event)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 10h5M8.5 7.5v5"/></svg>Envíos
      </button>
    </nav>`,
  styles: [`
    :host { display:block; }
    nav { display:flex; gap:4px; margin:16px 0; border-bottom:1px solid #c7d4e1; }
    button { display:flex; align-items:center; gap:8px; min-height:44px; padding:0 18px; border:0; border-bottom:3px solid transparent; color:#63758b; background:transparent; font:inherit; font-size:.85rem; font-weight:650; cursor:pointer; }
    svg { box-sizing:content-box; width:20px; height:20px; padding:5px; border:1px solid #cbd8e5; border-radius:8px; fill:none; stroke:currentColor; stroke-width:1.65; stroke-linecap:round; stroke-linejoin:round; background:rgba(255,255,255,.52); }
    button[aria-selected='true'] { border-bottom-color:#1c61e7; color:#174f9f; }
    button[aria-selected='true'] svg { border-color:#9fc1ec; background:#e5f0ff; }
    button:focus-visible { outline:2px solid #1c61e7; outline-offset:-2px; }
    button:disabled { opacity:.6; cursor:wait; }
  `],
})
export class PestanasOperacion {
  readonly base = input.required<string>();
  readonly valor = input<TipoOperacion>('paquetes');
  readonly deshabilitado = input(false);
  readonly cambiar = output<TipoOperacion>();

  mover(evento: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(evento.key) || this.deshabilitado()) return;
    evento.preventDefault();
    const tipo = evento.key === 'Home' ? 'paquetes' : evento.key === 'End' ? 'envios' : this.valor() === 'paquetes' ? 'envios' : 'paquetes';
    this.cambiar.emit(tipo);
    document.getElementById(`${this.base()}-${tipo}`)?.focus();
  }
}

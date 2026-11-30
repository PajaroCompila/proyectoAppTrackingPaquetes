import { HttpErrorResponse } from '@angular/common/http';
import { Component, input, output, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ServicioSesion } from '../../servicios/sesion.service';

const confirmacionCoincide = (grupo: AbstractControl): ValidationErrors | null =>
  grupo.get('contrasenaNueva')?.value === grupo.get('confirmacion')?.value ? null : { confirmacionDistinta: true };

@Component({
  selector: 'app-cambio-contrasena',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule],
  templateUrl: './cambio-contrasena.html',
  styleUrl: '../inicio-sesion/inicio-sesion.css',
})
export class CambioContrasena {
  readonly obligatorio = input(false);
  readonly cerrado = output<void>();
  readonly contrasenaCambiada = output<void>();
  readonly enviando = signal(false);
  readonly mensajeError = signal('');
  readonly formulario = new FormGroup({
    contrasenaActual: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] }),
    contrasenaNueva: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(10), Validators.maxLength(200), Validators.pattern(/^(?=.*[A-Za-z])(?=.*\d).+$/)],
    }),
    confirmacion: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  }, { validators: confirmacionCoincide });

  constructor(private readonly sesion: ServicioSesion) {}

  cerrar(): void {
    if (!this.enviando()) this.cerrado.emit();
  }

  guardar(): void {
    if (this.formulario.invalid || this.enviando()) {
      this.formulario.markAllAsTouched();
      return;
    }
    this.enviando.set(true);
    this.mensajeError.set('');
    const { contrasenaActual, contrasenaNueva } = this.formulario.getRawValue();
    this.sesion.cambiarContrasena(contrasenaActual, contrasenaNueva).subscribe({
      next: () => {
        this.enviando.set(false);
        this.formulario.reset();
        this.contrasenaCambiada.emit();
      },
      error: (error: HttpErrorResponse) => {
        this.enviando.set(false);
        this.mensajeError.set(
          typeof error.error?.mensaje === 'string' ? error.error.mensaje : 'No fue posible cambiar la contraseña',
        );
      },
    });
  }
}

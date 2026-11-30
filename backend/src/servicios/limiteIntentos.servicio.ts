import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";

interface RegistroIntentos {
  fallidos: number;
  inicioVentana: number;
  bloqueadoHasta: number;
}

export interface ParametrosLimiteIntentos {
  maximoPorCuenta: number;
  maximoPorDireccion: number;
  ventanaMs: number;
  bloqueoMs: number;
}

export const LIMITE_INTENTOS_PREDETERMINADO: ParametrosLimiteIntentos = {
  maximoPorCuenta: 5,
  maximoPorDireccion: 50,
  ventanaMs: 15 * 60 * 1000,
  bloqueoMs: 15 * 60 * 1000,
};

// Contadores en memoria del proceso: suficientes para una sola instancia del backend.
export class ServicioLimiteIntentos {
  private readonly registros = new Map<string, RegistroIntentos>();

  constructor(
    private readonly parametros: ParametrosLimiteIntentos = LIMITE_INTENTOS_PREDETERMINADO,
    private readonly ahora: () => number = Date.now,
  ) {}

  private claves(nombreUsuario: string, direccion: string) {
    return {
      cuenta: `cuenta:${nombreUsuario.trim().toLocaleLowerCase("es-HN")}|${direccion}`,
      direccion: `direccion:${direccion}`,
    };
  }

  private vigente(clave: string): RegistroIntentos | undefined {
    const registro = this.registros.get(clave);
    if (!registro) return undefined;
    const momento = this.ahora();
    if (registro.bloqueadoHasta <= momento && momento - registro.inicioVentana > this.parametros.ventanaMs) {
      this.registros.delete(clave);
      return undefined;
    }
    return registro;
  }

  comprobar(nombreUsuario: string, direccion: string): void {
    const momento = this.ahora();
    const { cuenta, direccion: claveDireccion } = this.claves(nombreUsuario, direccion);
    const bloqueo = Math.max(this.vigente(cuenta)?.bloqueadoHasta ?? 0, this.vigente(claveDireccion)?.bloqueadoHasta ?? 0);
    if (bloqueo > momento)
      throw new ErrorAplicacion(
        429,
        "INTENTOS_EXCEDIDOS",
        `Demasiados intentos fallidos. Intenta nuevamente en ${Math.ceil((bloqueo - momento) / 60000)} minuto(s)`,
      );
  }

  registrarFallo(nombreUsuario: string, direccion: string): void {
    const { cuenta, direccion: claveDireccion } = this.claves(nombreUsuario, direccion);
    this.incrementar(cuenta, this.parametros.maximoPorCuenta);
    this.incrementar(claveDireccion, this.parametros.maximoPorDireccion);
  }

  registrarExito(nombreUsuario: string, direccion: string): void {
    this.registros.delete(this.claves(nombreUsuario, direccion).cuenta);
  }

  private incrementar(clave: string, maximo: number): void {
    const momento = this.ahora();
    const registro = this.vigente(clave) ?? { fallidos: 0, inicioVentana: momento, bloqueadoHasta: 0 };
    registro.fallidos += 1;
    if (registro.fallidos >= maximo) {
      registro.bloqueadoHasta = momento + this.parametros.bloqueoMs;
      registro.fallidos = 0;
      registro.inicioVentana = momento;
    }
    this.registros.set(clave, registro);
  }
}

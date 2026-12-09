import { randomInt } from "node:crypto";

const MAYUSCULAS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const MINUSCULAS = "abcdefghijkmnopqrstuvwxyz";
const DIGITOS = "23456789";
const SIMBOLOS = "-_.!@#";
const TODOS = MAYUSCULAS + MINUSCULAS + DIGITOS + SIMBOLOS;
const LONGITUD_TEMPORAL = 14;

const caracterAleatorio = (conjunto: string): string => conjunto[randomInt(conjunto.length)]!;

export function generarContrasenaTemporal(): string {
  const caracteres = [
    caracterAleatorio(MAYUSCULAS),
    caracterAleatorio(MINUSCULAS),
    caracterAleatorio(DIGITOS),
    caracterAleatorio(SIMBOLOS),
  ];
  while (caracteres.length < LONGITUD_TEMPORAL) caracteres.push(caracterAleatorio(TODOS));
  for (let indice = caracteres.length - 1; indice > 0; indice--) {
    const destino = randomInt(indice + 1);
    [caracteres[indice], caracteres[destino]] = [caracteres[destino]!, caracteres[indice]!];
  }
  return caracteres.join("");
}

export function validarContrasenaNueva(contrasena: string, nombreUsuario: string): string | null {
  if (contrasena.length < 10) return "La contraseña debe tener al menos 10 caracteres";
  if (contrasena.length > 200) return "La contraseña es demasiado larga";
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(contrasena) || !/\d/.test(contrasena))
    return "La contraseña debe combinar letras y números";
  if (contrasena.toLocaleLowerCase("es-HN").includes(nombreUsuario.toLocaleLowerCase("es-HN")))
    return "La contraseña no debe contener el nombre de usuario";
  return null;
}

import { randomInt } from "node:crypto";
import type { ActualizacionEnvio, DatosEnvio, Envio, DatosRecepcion } from "../modelos/envio.js";
import type { IdentidadAutenticada } from "../modelos/usuario.js";
import type { RepositorioEnvios } from "../repositorios/envios.repositorio.js";
import { ErrorAplicacion } from "../utilidades/errorAplicacion.js";
import { normalizarTexto } from "../utilidades/normalizar.js";

export class ServicioEnvios {
  constructor(private readonly repositorio: RepositorioEnvios) {}

  listar(identidad: IdentidadAutenticada) {
    return this.repositorio.listar(identidad);
  }

  async crear(identidad: IdentidadAutenticada, datos: DatosEnvio): Promise<Envio> {
    const normalizados = { ...datos, nombreRemitente: normalizarTexto(datos.nombreRemitente), nombreDestinatario: normalizarTexto(datos.nombreDestinatario), descripcion: normalizarTexto(datos.descripcion), telefonoRemitente: datos.telefonoRemitente.trim(), telefonoDestinatario: datos.telefonoDestinatario.trim() };
    const numeroGuia = `PA-${new Date().getFullYear()}-${randomInt(100000, 1000000)}`;
    return this.repositorio.crear(numeroGuia, identidad.usuarioId, normalizados);
  }

  async consultar(numeroGuiaRecibido: string) {
    const numeroGuia = numeroGuiaRecibido.trim().toUpperCase();
    const buscarPorTerminacion = /^\d{6}$/.test(numeroGuia);
    if (!buscarPorTerminacion && !/^PA-\d{4}-\d{6}$/.test(numeroGuia))
      throw new ErrorAplicacion(400, "GUIA_INVALIDA", "Ingresa la guía completa o sus últimos seis dígitos");
    const envio = await this.repositorio.buscarPorGuia(numeroGuia, buscarPorTerminacion);
    if (!envio) throw new ErrorAplicacion(404, "GUIA_NO_ENCONTRADA", "No encontramos un envío con ese número de guía");
    return envio;
  }

  async actualizar(identidad: IdentidadAutenticada, envioId: number, datos: ActualizacionEnvio): Promise<Envio> {
    const normalizados = { ...datos, nombreRemitente: normalizarTexto(datos.nombreRemitente), nombreDestinatario: normalizarTexto(datos.nombreDestinatario), descripcion: normalizarTexto(datos.descripcion), telefonoRemitente: datos.telefonoRemitente.trim(), telefonoDestinatario: datos.telefonoDestinatario.trim() };
    const actualizado = await this.repositorio.actualizar(envioId, identidad, normalizados);
    if (!actualizado) throw new ErrorAplicacion(404, "ENVIO_NO_ENCONTRADO", "El envío no existe");
    return actualizado;
  }

  async eliminar(identidad: IdentidadAutenticada, envioId: number): Promise<void> {
    if (!(await this.repositorio.eliminar(envioId, identidad))) throw new ErrorAplicacion(404, "ENVIO_NO_ENCONTRADO", "El envío no existe");
  }
  listarRecepciones() { return this.repositorio.listarRecepciones(); }
  listarRecepcionesDespachos() { return this.repositorio.listarRecepcionesDespachos(); }
  async registrarRecepcionesDespachos(despachoIds: number[], usuarioRecibeId: number) {
    const resultado = await this.repositorio.registrarRecepcionesDespachos(despachoIds, usuarioRecibeId);
    if (!resultado) throw new ErrorAplicacion(400, 'RECEPCION_INVALIDA', 'No se registro el lote. Verifica que los envios tengan paquetes pendientes que no esten ya en tu posesion');
    return resultado;
  }
  listarDisponiblesParaRecepcion(usuarioId: number) { return this.repositorio.listarDisponiblesParaRecepcion(usuarioId); }
  listarRecibidos(usuarioId: number) { return this.repositorio.listarRecibidos(usuarioId); }
  usuariosActivos() { return this.repositorio.usuariosActivos(); }
  async registrarRecepcion(datos: DatosRecepcion) { const resultado=await this.repositorio.registrarRecepcion(datos); if(!resultado) throw new ErrorAplicacion(400,"RECEPCION_INVALIDA","Verifica el envío y el usuario receptor"); return resultado; }
  async registrarRecepciones(envioIds: number[], usuarioRecibeId: number) {
    const resultados = await this.repositorio.registrarRecepciones(envioIds, usuarioRecibeId);
    if (!resultados) throw new ErrorAplicacion(400, "RECEPCION_INVALIDA", "No se registro el lote. Verifica que los paquetes sigan en transito y no esten ya en tu posesion");
    return resultados;
  }
}

import { crearAplicacion } from "./aplicacion.js";
import { cargarConfiguracion } from "./configuracion/entorno.js";
import { RepositorioUsuariosSql } from "./repositorios/usuarios.repositorio.js";
import { RepositorioSucursalesSql } from "./repositorios/sucursales.repositorio.js";
import { RepositorioEnviosSql } from "./repositorios/envios.repositorio.js";
import { RepositorioDespachosSql } from "./repositorios/despachos.repositorio.js";
import { obtenerConexion } from "./baseDatos/conexion.js";

const configuracion = cargarConfiguracion();
const repositorio = new RepositorioUsuariosSql(configuracion);
const repositorioSucursales = new RepositorioSucursalesSql(configuracion);
const repositorioEnvios = new RepositorioEnviosSql(configuracion);
const repositorioDespachos = new RepositorioDespachosSql(configuracion);
const aplicacion = crearAplicacion(configuracion, repositorio, repositorioSucursales, repositorioEnvios, repositorioDespachos, undefined, {
  verificarBaseDatos: async () => {
    const conexion = await obtenerConexion(configuracion);
    await conexion.request().query("SELECT 1 AS disponible");
  },
});

aplicacion.listen(configuracion.puerto, () => {
  console.log(`API disponible en el puerto ${configuracion.puerto}`);
});

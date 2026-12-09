import argon2 from "argon2";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { crearAplicacion, type OpcionesAplicacion } from "./aplicacion.js";
import type { Configuracion } from "./configuracion/entorno.js";
import type { IdentidadAutenticada } from "./modelos/usuario.js";
import { rutasDocumentadas } from "./documentacion/openapi.js";
import { RepositorioUsuariosMemoria } from "./pruebas/repositorioUsuariosMemoria.js";
import type { RepositorioDespachosSql } from "./repositorios/despachos.repositorio.js";
import type { RepositorioEnvios } from "./repositorios/envios.repositorio.js";
import type { RepositorioSucursales } from "./repositorios/sucursales.repositorio.js";
import { ServicioLimiteIntentos } from "./servicios/limiteIntentos.servicio.js";
import { ServicioUsuarios } from "./servicios/usuarios.servicio.js";
import { generarContrasenaTemporal, validarContrasenaNueva } from "./utilidades/contrasenaTemporal.js";

const configuracion: Configuracion = {
  puerto: 3000,
  origenFrontend: "http://localhost:4200",
  tokenSecreto: "y".repeat(48),
  tokenDuracion: "1h",
  produccion: false,
  sql: {
    server: "no-utilizado",
    port: 1433,
    database: "pruebas",
    user: "pruebas",
    password: "x",
    options: { encrypt: false, trustServerCertificate: true },
    pool: { min: 0, max: 1, idleTimeoutMillis: 1000 },
  },
};
const ORIGEN = configuracion.origenFrontend;
const CONTRASENA = "Correcta-2026";

async function crearCuenta(repositorio: RepositorioUsuariosMemoria, nombreUsuario: string, rol: IdentidadAutenticada["rol"], debeCambiarContrasena = false) {
  return repositorio.crear({
    nombres: "Prueba", apellidos: "Seguridad", nombreUsuario, correoElectronico: `${nombreUsuario}@example.test`,
    rol, sucursalId: 1, contrasenaHash: await argon2.hash(CONTRASENA),
  }, { debeCambiarContrasena });
}
const iniciar = (aplicacion: ReturnType<typeof crearAplicacion>, nombreUsuario: string, contrasena = CONTRASENA) =>
  request(aplicacion).post("/api/sesion/iniciar").set("Origin", ORIGEN).send({ nombreUsuario, contrasena });
const cookieDe = (respuesta: request.Response) => String(respuesta.headers["set-cookie"]?.[0] ?? "").split(";")[0]!;

describe("Contraseñas temporales", () => {
  it("son aleatorias, de 14 caracteres y cumplen la política", () => {
    const generadas = new Set(Array.from({ length: 200 }, generarContrasenaTemporal));
    expect(generadas.size).toBe(200);
    for (const contrasena of generadas) {
      expect(contrasena).toHaveLength(14);
      expect(validarContrasenaNueva(contrasena, "usuario.prueba")).toBeNull();
    }
  });
  it("rechazan contraseñas débiles", () => {
    expect(validarContrasenaNueva("corta1", "ana")).not.toBeNull();
    expect(validarContrasenaNueva("sololetrasaqui", "ana")).not.toBeNull();
    expect(validarContrasenaNueva("ana.lopez2026x", "ana.lopez")).not.toBeNull();
    expect(validarContrasenaNueva("Valida-2026", "ana")).toBeNull();
  });
});

describe("Protecciones de cuentas administrativas", () => {
  let repositorio: RepositorioUsuariosMemoria;
  let servicio: ServicioUsuarios;
  let administrador: IdentidadAutenticada;
  beforeEach(async () => {
    repositorio = new RepositorioUsuariosMemoria();
    servicio = new ServicioUsuarios(repositorio);
    const creado = await crearCuenta(repositorio, "admin.unico", "administrador");
    administrador = { usuarioId: creado.usuarioId, nombreUsuario: creado.nombreUsuario, rol: "administrador", sucursalId: 1 };
  });
  const datos = (rol: IdentidadAutenticada["rol"], activo: boolean) => ({
    sucursalId: 1, nombres: "Prueba", apellidos: "Seguridad", nombreUsuario: "admin.unico",
    correoElectronico: "admin.unico@example.test", rol, activo, restablecerContrasena: false,
  });
  it("impide cambiar el propio rol", async () => {
    await expect(servicio.actualizar(administrador, administrador.usuarioId, datos("supervisor", true)))
      .rejects.toMatchObject({ codigo: "ROL_PROPIO" });
  });
  it("impide desactivar la propia cuenta", async () => {
    await expect(servicio.actualizar(administrador, administrador.usuarioId, datos("administrador", false)))
      .rejects.toMatchObject({ codigo: "DESACTIVACION_PROPIA" });
  });
  it("impide desactivar al último administrador activo", async () => {
    const otro = await crearCuenta(repositorio, "admin.dos", "administrador");
    const segundo: IdentidadAutenticada = { usuarioId: otro.usuarioId, nombreUsuario: "admin.dos", rol: "administrador", sucursalId: 1 };
    await servicio.actualizar(segundo, administrador.usuarioId, datos("administrador", false));
    await repositorio.actualizar(administrador.usuarioId, { ...datos("administrador", true) });
    await expect(repositorio.actualizar(otro.usuarioId, {
      ...datos("administrador", false), nombreUsuario: "admin.dos", correoElectronico: "admin.dos@example.test",
    }).then(() => repositorio.actualizar(administrador.usuarioId, { ...datos("administrador", false) })))
      .rejects.toMatchObject({ codigo: "ULTIMO_ADMINISTRADOR" });
  });
  it("registra auditoría de la creación y del restablecimiento", async () => {
    const creado = await servicio.crear(administrador, {
      sucursalId: 1, nombres: "Ana", apellidos: "López", nombreUsuario: "ana.lopez", correoElectronico: "ana@example.test", rol: "usuario",
    });
    await servicio.actualizar(administrador, creado.usuario.usuarioId, {
      sucursalId: 1, nombres: "Ana", apellidos: "López", nombreUsuario: "ana.lopez", correoElectronico: "ana@example.test",
      rol: "usuario", activo: true, restablecerContrasena: true,
    });
    const acciones = (await servicio.listarAuditoria(administrador)).map((registro) => registro.accion);
    expect(acciones).toEqual(["restablecer_contrasena", "crear_usuario"]);
    expect(JSON.stringify(repositorio.auditoria)).not.toContain(creado.contrasenaTemporal);
  });
});

describe("Sesiones y autenticación (API)", () => {
  let repositorio: RepositorioUsuariosMemoria;
  let aplicacion: ReturnType<typeof crearAplicacion>;
  beforeEach(async () => {
    repositorio = new RepositorioUsuariosMemoria();
    await crearCuenta(repositorio, "admin.api", "administrador");
    await crearCuenta(repositorio, "nuevo.api", "usuario", true);
    aplicacion = crearAplicacion(configuracion, repositorio, undefined, undefined, undefined,
      new ServicioLimiteIntentos({ maximoPorCuenta: 3, maximoPorDireccion: 100, ventanaMs: 60000, bloqueoMs: 60000 }));
  });
  it("invalida el token después del cierre de sesión", async () => {
    const cookie = cookieDe(await iniciar(aplicacion, "admin.api"));
    expect((await request(aplicacion).get("/api/usuarios").set("Cookie", cookie)).status).toBe(200);
    expect((await request(aplicacion).post("/api/sesion/cerrar").set("Origin", ORIGEN).set("Cookie", cookie)).status).toBe(204);
    expect((await request(aplicacion).get("/api/usuarios").set("Cookie", cookie)).status).toBe(401);
  });
  it("bloquea la cuenta tras intentos fallidos aunque luego se use la contraseña correcta", async () => {
    for (let intento = 0; intento < 3; intento++) expect((await iniciar(aplicacion, "admin.api", "Incorrecta-1")).status).toBe(401);
    const respuesta = await iniciar(aplicacion, "admin.api");
    expect(respuesta.status).toBe(429);
    expect(respuesta.body).toMatchObject({ codigo: "INTENTOS_EXCEDIDOS" });
  });
  it("exige cambiar la contraseña temporal antes de operar", async () => {
    const inicio = await iniciar(aplicacion, "nuevo.api");
    expect(inicio.body.usuario.debeCambiarContrasena).toBe(true);
    const cookie = cookieDe(inicio);
    const bloqueada = await request(aplicacion).get("/api/auditoria").set("Cookie", cookie);
    expect(bloqueada.body).toMatchObject({ codigo: "CAMBIO_CONTRASENA_REQUERIDO" });
    const cambio = await request(aplicacion).post("/api/sesion/contrasena").set("Origin", ORIGEN).set("Cookie", cookie)
      .send({ contrasenaActual: CONTRASENA, contrasenaNueva: "NuevaClave-2026" });
    expect(cambio.status).toBe(200);
    expect(cambio.body.usuario.debeCambiarContrasena).toBe(false);
    expect((await request(aplicacion).get("/api/sesion/actual").set("Cookie", cookie)).status).toBe(401);
    expect((await request(aplicacion).get("/api/sesion/actual").set("Cookie", cookieDe(cambio))).status).toBe(200);
  });
  it("rechaza un cambio con contraseña actual incorrecta o nueva débil", async () => {
    const cookie = cookieDe(await iniciar(aplicacion, "nuevo.api"));
    const cambiar = (contrasenaActual: string, contrasenaNueva: string) => request(aplicacion).post("/api/sesion/contrasena")
      .set("Origin", ORIGEN).set("Cookie", cookie).send({ contrasenaActual, contrasenaNueva });
    expect((await cambiar("Otra-2026x", "NuevaClave-2026")).body.codigo).toBe("CONTRASENA_ACTUAL_INCORRECTA");
    expect((await cambiar(CONTRASENA, "debil")).body.codigo).toBe("CONTRASENA_DEBIL");
    expect((await cambiar(CONTRASENA, CONTRASENA)).body.codigo).toBe("CONTRASENA_REPETIDA");
  });
  it("agrega cabeceras de seguridad y responde 400/413 ante cuerpos inválidos", async () => {
    const malformado = await request(aplicacion).post("/api/sesion/iniciar").set("Origin", ORIGEN)
      .set("Content-Type", "application/json").send("{\"nombreUsuario\":");
    expect(malformado.status).toBe(400);
    expect(malformado.headers["x-content-type-options"]).toBe("nosniff");
    expect(malformado.headers["x-frame-options"]).toBe("DENY");
    expect(malformado.headers["content-security-policy"]).toContain("default-src 'none'");
    const grande = await request(aplicacion).post("/api/sesion/iniciar").set("Origin", ORIGEN)
      .send({ nombreUsuario: "a", contrasena: "x".repeat(25000) });
    expect(grande.status).toBe(413);
  });
});

const crear = (opciones: OpcionesAplicacion = {}, config = configuracion) =>
  crearAplicacion(config, new RepositorioUsuariosMemoria(), undefined, undefined, undefined, undefined, opciones);

describe("Cabeceras de seguridad", () => {
  it("incluye HSTS, CSP, X-Frame-Options y nosniff en las respuestas de la API", async () => {
    const respuesta = await request(crear()).get("/api/salud");
    expect(respuesta.headers["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
    expect(respuesta.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(respuesta.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(respuesta.headers["x-frame-options"]).toBe("DENY");
    expect(respuesta.headers["x-content-type-options"]).toBe("nosniff");
    expect(respuesta.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("Verificación de salud", () => {
  it("informa la base de datos como disponible", async () => {
    const respuesta = await request(crear({ verificarBaseDatos: async () => undefined })).get("/api/salud");
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({ estado: "disponible", baseDatos: "disponible" });
  });
  it("responde 503 cuando la base de datos no está disponible", async () => {
    const respuesta = await request(
      crear({ verificarBaseDatos: async () => { throw new Error("sin conexión"); } }),
    ).get("/api/salud");
    expect(respuesta.status).toBe(503);
    expect(respuesta.body).toMatchObject({ estado: "degradado", baseDatos: "no_disponible" });
  });
});

describe("Bitácora de solicitudes", () => {
  it("registra método, ruta y estado sin guardar el cuerpo de la solicitud", async () => {
    const lineas: string[] = [];
    await request(crear({ escribirBitacora: (linea: string) => { lineas.push(linea); } }))
      .post("/api/sesion/iniciar")
      .set("Origin", configuracion.origenFrontend)
      .send({ nombreUsuario: "admin", contrasena: "secreto-que-no-debe-aparecer" });
    expect(lineas).toHaveLength(1);
    const registro = JSON.parse(lineas[0]!);
    expect(registro).toMatchObject({ metodo: "POST", ruta: "/api/sesion/iniciar", estado: 401, nivel: "advertencia" });
    expect(lineas[0]).not.toContain("secreto-que-no-debe-aparecer");
  });
});

describe("Documentación OpenAPI", () => {
  it("publica la especificación fuera de producción", async () => {
    const respuesta = await request(crear()).get("/api/documentacion/openapi.json");
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.openapi).toBe("3.1.0");
    expect(respuesta.body.components.securitySchemes.cookieSesion).toMatchObject({ in: "cookie", name: "sesionTracking" });
  });
  it("no publica la documentación en producción", async () => {
    const respuesta = await request(crear({}, { ...configuracion, produccion: true })).get("/api/documentacion/openapi.json");
    expect(respuesta.status).toBe(404);
  });
  it("documenta todas las rutas registradas en la API", async () => {
    // Los repositorios no se consultan al registrar rutas; solo se necesita su presencia.
    const aplicacion = crearAplicacion(
      configuracion,
      new RepositorioUsuariosMemoria(),
      {} as RepositorioSucursales,
      {} as RepositorioEnvios,
      {} as RepositorioDespachosSql,
    );
    const pila = (aplicacion as unknown as { router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } }).router.stack;
    const registradas = pila
      .filter((capa) => capa.route && capa.route.path.startsWith("/api/") && !capa.route.path.startsWith("/api/documentacion"))
      .flatMap((capa) => Object.keys(capa.route!.methods).map((metodo) => `${metodo} ${capa.route!.path}`))
      .sort();
    const documentadas = rutasDocumentadas.map((ruta) => `${ruta.metodo} ${ruta.ruta}`).sort();
    expect(documentadas).toEqual(registradas);
  });
});

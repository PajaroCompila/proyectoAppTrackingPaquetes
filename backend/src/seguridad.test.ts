import request from "supertest";
import { describe, expect, it } from "vitest";
import { crearAplicacion } from "./aplicacion.js";
import type { Configuracion } from "./configuracion/entorno.js";
import { rutasDocumentadas } from "./documentacion/openapi.js";
import { INTENTOS_INICIO_SESION } from "./middlewares/seguridad.js";
import { RepositorioUsuariosMemoria } from "./pruebas/repositorioUsuariosMemoria.js";
import type { RepositorioDespachosSql } from "./repositorios/despachos.repositorio.js";
import type { RepositorioEnvios } from "./repositorios/envios.repositorio.js";
import type { RepositorioSucursales } from "./repositorios/sucursales.repositorio.js";

const configuracion: Configuracion = {
  puerto: 3000,
  origenFrontend: "http://localhost:4200",
  tokenSecreto: "x".repeat(48),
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

const crear = (opciones = {}, config = configuracion) =>
  crearAplicacion(config, new RepositorioUsuariosMemoria(), undefined, undefined, undefined, opciones);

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

describe("Límite de intentos de inicio de sesión", () => {
  it(`bloquea el intento ${INTENTOS_INICIO_SESION + 1} tras ${INTENTOS_INICIO_SESION} fallos`, async () => {
    const aplicacion = crear();
    const intentar = () =>
      request(aplicacion)
        .post("/api/sesion/iniciar")
        .set("Origin", configuracion.origenFrontend)
        .send({ nombreUsuario: "admin", contrasena: "contrasena-incorrecta" });
    for (let intento = 1; intento <= INTENTOS_INICIO_SESION; intento++) {
      expect((await intentar()).status).toBe(401);
    }
    const bloqueado = await intentar();
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.body).toMatchObject({ codigo: "DEMASIADOS_INTENTOS" });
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
    await request(crear({ escribirBitacora: (linea: string) => lineas.push(linea) }))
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

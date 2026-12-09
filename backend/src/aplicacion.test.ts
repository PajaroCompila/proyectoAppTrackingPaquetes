import request from "supertest";
import { describe, expect, it } from "vitest";
import { crearAplicacion } from "./aplicacion.js";
import type { Configuracion } from "./configuracion/entorno.js";
import { RepositorioUsuariosMemoria } from "./pruebas/repositorioUsuariosMemoria.js";
import { ServicioSesion } from "./servicios/sesion.servicio.js";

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

describe("Protección del endpoint de usuarios", () => {
  it('aplica cambios de rol e inactivacion a una sesion existente', async () => {
    const repositorio = new RepositorioUsuariosMemoria();
    const usuario = await repositorio.crear({ nombres: 'Prueba', apellidos: 'Sesion', nombreUsuario: 'prueba',
      correoElectronico: 'prueba@example.invalid', rol: 'administrador', sucursalId: 1, contrasenaHash: 'no-utilizada' },
      { debeCambiarContrasena: false });
    const sesion = new ServicioSesion(configuracion.tokenSecreto, '1h');
    const token = sesion.crearToken({ usuarioId: usuario.usuarioId, nombreUsuario: usuario.nombreUsuario, rol: 'administrador', sucursalId: 1, versionSesion: usuario.versionSesion });
    const aplicacion = crearAplicacion(configuracion, repositorio);
    const consultar = () => request(aplicacion).get('/api/usuarios').set('Cookie', `sesionTracking=${token}`);
    expect((await consultar()).status).toBe(200);
    usuario.rol = 'usuario';
    expect((await consultar()).status).toBe(403);
    usuario.activo = false;
    expect((await consultar()).status).toBe(401);
  });
  it("rechaza una solicitud sin token", async () => {
    const respuesta = await request(
      crearAplicacion(configuracion, new RepositorioUsuariosMemoria()),
    )
      .post("/api/usuarios")
      .set("Origin", configuracion.origenFrontend)
      .send({});
    expect(respuesta.status).toBe(401);
    expect(respuesta.body).toMatchObject({ codigo: "SESION_REQUERIDA" });
  });
  it("rechaza una solicitud con token inválido", async () => {
    const respuesta = await request(
      crearAplicacion(configuracion, new RepositorioUsuariosMemoria()),
    )
      .post("/api/usuarios")
      .set("Origin", configuracion.origenFrontend)
      .set("Cookie", "sesionTracking=token-invalido")
      .send({});
    expect(respuesta.status).toBe(401);
    expect(respuesta.body).toMatchObject({ codigo: "SESION_INVALIDA" });
  });
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sql from 'mssql';
import { chromium } from '../../frontend/node_modules/playwright-core/index.mjs';
import { cargarConfiguracion } from '../dist/configuracion/entorno.js';
import { ServicioSesion } from '../dist/servicios/sesion.servicio.js';
import { NOMBRE_COOKIE } from '../dist/middlewares/autenticacion.js';

const config = cargarConfiguracion();
const db = await new sql.ConnectionPool(config.sql).connect();
const api = `http://localhost:${config.puerto}/api`;
const marca = `qa-${randomUUID().slice(0, 8)}`;
let browser;
let usuarioId;
let sucursalId;
const paquetes = [];
const cuentasTemporales = [];
const contrasenaDefinitiva = () => `Verifica${randomUUID().replace(/-/g, '').slice(0, 8)}7`;
const selectoresModulo = {
  Recepciones: 'app-recepciones', 'Sucursales y destinos': 'app-sucursales', Seguimiento: 'app-seguimiento-envios',
  Paquetes: 'app-envios', 'Envíos': 'app-despachos', Usuarios: 'app-crear-usuario',
};
async function abrirModulo(pagina, nombre, modulos) {
  await pagina.locator('.menu').getByRole('button', { name: nombre, exact: true }).click();
  await pagina.locator(selectoresModulo[nombre]).waitFor();
  assert.equal(await pagina.locator(modulos).count(), 1, `Solo debe estar visible el modulo ${nombre}`);
}

async function pedir(context, ruta, method = 'GET', data, status = 200) {
  const r = await context.request.fetch(`${api}${ruta}`, { method, data, headers: { Origin: config.origenFrontend } });
  // No se imprimen cuerpos: algunas respuestas contienen contrasenas temporales.
  assert.equal(r.status(), status, `${method} ${ruta}: estado ${r.status()}, esperado ${status}`);
  return status === 204 ? undefined : r.json();
}

try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const admin = await browser.newContext();
  const identidad = (await db.request().query(`SELECT TOP(1) usuarioId,nombreUsuario,rol,sucursalId,versionSesion
    FROM dbo.Usuarios WHERE activo=1 AND debeCambiarContrasena=0 AND rol='administrador'`)).recordset[0];
  assert.ok(identidad, 'Se requiere un administrador activo');
  await admin.addCookies([{ name: NOMBRE_COOKIE, value: new ServicioSesion(config.tokenSecreto, '10m').crearToken(identidad),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Strict' }]);
  const anonimo = await browser.newContext();
  await pedir(anonimo, '/envios', 'GET', undefined, 401);
  await pedir(anonimo, '/sesion/iniciar', 'POST', { nombreUsuario: marca, contrasena: 'invalida' }, 401);

  const catalogo = await pedir(admin, '/ubicaciones');
  assert.equal(catalogo.departamentos.length, 18);
  assert.ok(catalogo.ciudades.length >= 298);
  const ciudad = catalogo.ciudades[0];
  const datosSucursal = { nombre: marca, codigo: marca, direccion: 'Direccion temporal de prueba',
    departamentoCodigo: ciudad.departamentoCodigo, ciudadCodigo: ciudad.codigo, telefono: '99990000' };
  const sucursal = await pedir(admin, '/sucursales', 'POST', datosSucursal, 201);
  sucursalId = sucursal.sucursalId;
  await pedir(admin, '/sucursales', 'POST', datosSucursal, 409);
  assert.equal((await pedir(admin, `/sucursales/${sucursalId}`, 'PATCH', { ...datosSucursal, nombre: `${marca} editada` })).nombre, `${marca} editada`);
  console.log('OK: catalogo, creacion, duplicados y edicion de sucursales');

  const datosUsuario = { nombres: 'Prueba', apellidos: 'Temporal', nombreUsuario: marca,
    correoElectronico: `${marca}@example.invalid`, rol: 'usuario', sucursalId: identidad.sucursalId };
  const nuevo = await pedir(admin, '/usuarios', 'POST', datosUsuario, 201);
  usuarioId = nuevo.usuario.usuarioId;
  cuentasTemporales.push(usuarioId);
  await pedir(admin, '/usuarios', 'POST', datosUsuario, 409);
  const operador = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const pagina = await operador.newPage();
  const errores = [];
  pagina.on('pageerror', e => errores.push(e.message));
  await pagina.goto(config.origenFrontend);
  await pagina.getByRole('button', { name: 'Ingresar al sistema', exact: true }).click();
  await pagina.locator('#nombreUsuario').fill(marca);
  await pagina.locator('#contrasena').fill(nuevo.contrasenaTemporal);
  await pagina.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await pagina.locator('#contrasenaNueva').waitFor();
  await pedir(operador, '/envios', 'GET', undefined, 403);
  const contrasenaOperador = contrasenaDefinitiva();
  await pagina.locator('#contrasenaActual').fill(nuevo.contrasenaTemporal);
  await pagina.locator('#contrasenaNueva').fill(contrasenaOperador);
  await pagina.locator('#confirmacion').fill(contrasenaOperador);
  await pagina.getByRole('button', { name: 'Guardar contraseña', exact: true }).click();
  await pagina.locator('.menu').waitFor();
  assert.equal((await pedir(operador, '/sesion/actual')).usuario.usuarioId, usuarioId);
  await pedir(operador, '/usuarios', 'GET', undefined, 403);
  await pedir(operador, '/sucursales', 'POST', datosSucursal, 403);
  console.log('OK: creacion de usuario, login desde navegador, cambio obligatorio de contrasena y permisos');

  const cambios = { ...datosUsuario, sucursalId, activo: true, restablecerContrasena: false };
  await pedir(admin, `/usuarios/${usuarioId}`, 'PATCH', cambios);
  assert.equal((await pedir(operador, '/sesion/actual')).usuario.sucursalId, sucursalId);
  const paquete = await pedir(operador, '/envios', 'POST', { nombreRemitente: 'Prueba', telefonoRemitente: '99990000',
    nombreDestinatario: 'Destino', telefonoDestinatario: '99990001', descripcion: 'Facturas temporales', cantidadPaquetes: 1 }, 201);
  paquetes.push(paquete.envioId);
  const envio = await pedir(operador, '/despachos', 'POST', { puntoDestinoId: identidad.sucursalId, envioIds: [paquete.envioId] }, 201);
  assert.equal(envio.puntoOrigenId, sucursalId);
  assert.ok(envio.guias.includes(paquete.numeroGuia));
  console.log('OK: envio con paquetes despues de cambiar sucursal sin cerrar sesion');

  await pagina.reload();
  const modulos = 'app-envios,app-despachos,app-recepciones,app-sucursales,app-seguimiento-envios,app-crear-usuario';
  for (const nombre of ['Recepciones', 'Sucursales y destinos', 'Recepciones', 'Seguimiento', 'Paquetes', 'Envíos']) {
    await abrirModulo(pagina, nombre, modulos);
  }
  console.log('OK: navegacion entre paquetes, envios, recepciones, seguimiento y sucursales');

  const carga = [];
  for (const descripcion of ['Caja para envio administrado', 'Facturas para envio administrado']) {
    const p = await pedir(operador, '/envios', 'POST', { ...paquete, descripcion }, 201);
    paquetes.push(p.envioId);
    carga.push(p);
  }
  const paginaAdmin = await admin.newPage();
  paginaAdmin.on('pageerror', e => errores.push(e.message));
  await paginaAdmin.goto(config.origenFrontend);
  for (const nombre of ['Recepciones', 'Usuarios', 'Sucursales y destinos', 'Envíos']) {
    await abrirModulo(paginaAdmin, nombre, modulos);
  }
  await paginaAdmin.locator('p-select[formControlName="puntoDestinoId"]').click();
  await paginaAdmin.getByRole('option').filter({ hasText: `${marca} editada` }).click();
  for (const p of carga) await paginaAdmin.locator('.paquete-disponible').filter({ hasText: p.numeroGuia }).getByRole('checkbox').check();
  const registrado = paginaAdmin.waitForResponse(r => r.url() === `${api}/despachos` && r.request().method() === 'POST');
  await paginaAdmin.getByRole('button', { name: 'Registrar envío', exact: true }).click();
  const respuesta = await registrado;
  assert.equal(respuesta.status(), 201);
  const envioAdmin = await respuesta.json();
  assert.ok(carga.every(p => envioAdmin.guias.includes(p.numeroGuia)));
  await paginaAdmin.reload();
  await paginaAdmin.locator('.menu').getByRole('button', { name: 'Envíos', exact: true }).click();
  await paginaAdmin.locator('.lista-despachos').getByText(envioAdmin.guias, { exact: true }).waitFor();
  console.log('OK: administrador agrega paquetes de otro usuario y el envio persiste al recargar');

  const supervisor = (await db.request().query("SELECT TOP(1) usuarioId,nombreUsuario,rol,sucursalId,versionSesion FROM dbo.Usuarios WHERE activo=1 AND debeCambiarContrasena=0 AND rol='supervisor'")).recordset[0];
  if (supervisor) {
    const contextoSupervisor = await browser.newContext();
    await contextoSupervisor.addCookies([{ name: NOMBRE_COOKIE, value: new ServicioSesion(config.tokenSecreto, '5m').crearToken(supervisor), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Strict' }]);
    const p = await pedir(operador, '/envios', 'POST', { ...paquete, descripcion: 'Paquete para supervisor' }, 201);
    paquetes.push(p.envioId);
    assert.ok((await pedir(contextoSupervisor, '/despachos/paquetes')).some(x => x.envioId === p.envioId));
    const destinoSupervisor = supervisor.sucursalId === sucursalId ? identidad.sucursalId : sucursalId;
    await pedir(contextoSupervisor, '/despachos', 'POST', { puntoDestinoId: destinoSupervisor, envioIds: [p.envioId] }, 201);
    console.log('OK: supervisor genera envio con paquete de usuario normal');
  }

  await pagina.locator('.menu').getByRole('button', { name: 'Recepciones', exact: true }).click();
  for (const p of carga) {
    await pagina.locator('input[name="guia"]').fill(p.numeroGuia);
    await pagina.getByRole('button', { name: 'Agregar', exact: true }).click();
    await pagina.locator('.lote').getByText(p.numeroGuia, { exact: true }).waitFor();
  }
  const recibido = pagina.waitForResponse(r => r.url() === `${api}/recepciones/lote` && r.request().method() === 'POST');
  await pagina.getByRole('button', { name: 'Registrar recepciones', exact: true }).click();
  assert.equal((await recibido).status(), 201);
  assert.equal((await pedir(admin, '/despachos')).find(x => x.despachoId === envioAdmin.despachoId).estado, 'despachado');
  for (const p of carga) assert.equal((await pedir(operador, `/envios/guia/${p.numeroGuia}`)).estadoActual, 'en_transito');
  console.log('OK: la recepcion de un usuario operativo en destino es custodia intermedia y no cierra el envio');

  const datosSupervisor = { ...datosUsuario, nombreUsuario: `${marca}-s`, correoElectronico: `${marca}-s@example.invalid`,
    rol: 'supervisor', sucursalId };
  const supervisorDestino = await pedir(admin, '/usuarios', 'POST', datosSupervisor, 201);
  cuentasTemporales.push(supervisorDestino.usuario.usuarioId);
  const receptorFinal = await browser.newContext();
  await pedir(receptorFinal, '/sesion/iniciar', 'POST', { nombreUsuario: datosSupervisor.nombreUsuario, contrasena: supervisorDestino.contrasenaTemporal });
  await pedir(receptorFinal, '/recepciones/lote', 'POST', { envioIds: carga.map(p => p.envioId) }, 403);
  await pedir(receptorFinal, '/sesion/contrasena', 'POST', { contrasenaActual: supervisorDestino.contrasenaTemporal, contrasenaNueva: contrasenaDefinitiva() });
  const recepcionFinal = await pedir(receptorFinal, '/recepciones/lote', 'POST', { envioIds: carga.map(p => p.envioId) }, 201);
  assert.ok(recepcionFinal.every(r => r.entregaFinal));
  assert.equal((await pedir(admin, '/despachos')).find(x => x.despachoId === envioAdmin.despachoId).estado, 'recibido');
  for (const p of carga) {
    const guardado = (await pedir(operador, '/envios')).find(x => x.envioId === p.envioId);
    assert.equal(guardado.usuarioQueRegistraId, usuarioId);
    assert.equal(guardado.estadoActual, 'recibido');
    assert.equal(guardado.usuarioEnPosesionId, supervisorDestino.usuario.usuarioId);
    assert.equal((await pedir(operador, `/envios/guia/${p.numeroGuia.slice(-6)}`)).estadoActual, 'recibido');
  }
  console.log('OK: recepcion final por supervisor de destino, cierre del envio y seguimiento por guia corta');
  await pedir(admin, `/usuarios/${usuarioId}`, 'PATCH', { ...cambios, activo: false });
  await pedir(operador, '/envios', 'GET', undefined, 401);
  await pedir(admin, `/usuarios/${usuarioId}`, 'PATCH', cambios);
  await pagina.locator('.menu').getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await pagina.getByRole('button', { name: 'Ingresar al sistema', exact: true }).waitFor();
  await pedir(operador, '/envios', 'GET', undefined, 401);
  assert.deepEqual(errores, []);
  console.log('OK: usuario inactivo y cierre de sesion');
} finally {
  await browser?.close();
  for (const id of paquetes) await db.request().input('id', sql.Int, id).query(`
    SET XACT_ABORT ON; BEGIN TRANSACTION;
    DECLARE @d TABLE(id INT);
    INSERT @d SELECT despachoId FROM dbo.DespachoPaquetes WHERE envioId=@id;
    DELETE dbo.RecepcionesEnvio WHERE envioId=@id;
    UPDATE dbo.RecepcionesEnvio SET recepcionDespachoId=NULL
    WHERE recepcionDespachoId IN (
      SELECT recepcionId FROM dbo.RecepcionesDespacho WHERE despachoId IN (SELECT id FROM @d)
    );
    DELETE dbo.RecepcionesDespacho WHERE despachoId IN (SELECT id FROM @d);
    DELETE dbo.DespachoPaquetes WHERE envioId=@id;
    DELETE dbo.Despachos WHERE despachoId IN (SELECT id FROM @d)
      AND NOT EXISTS (SELECT 1 FROM dbo.DespachoPaquetes p WHERE p.despachoId=dbo.Despachos.despachoId);
    DELETE dbo.Envios WHERE envioId=@id; COMMIT;`);
  for (const id of cuentasTemporales) await db.request().input('id', sql.Int, id).query('DELETE dbo.Usuarios WHERE usuarioId=@id');
  if (sucursalId) await db.request().input('id', sql.Int, sucursalId).query('DELETE dbo.Sucursales WHERE sucursalId=@id');
  await db.close();
  console.log('Datos temporales de verificacion eliminados');
}

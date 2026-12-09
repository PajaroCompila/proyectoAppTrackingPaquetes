import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sql from 'mssql';
import { chromium } from '../../frontend/node_modules/playwright-core/index.mjs';
import { cargarConfiguracion } from '../dist/configuracion/entorno.js';
import { ServicioSesion } from '../dist/servicios/sesion.servicio.js';
import { NOMBRE_COOKIE } from '../dist/middlewares/autenticacion.js';

const configuracion = cargarConfiguracion();
const conexion = await new sql.ConnectionPool(configuracion.sql).connect();
const sesiones = new ServicioSesion(configuracion.tokenSecreto, '5m');
const api = `http://localhost:${configuracion.puerto}/api`;
const evidencias = join(tmpdir(), 'tracking-verificacion');
const envioIds = new Set();
let browser;
let contexto;
let destinoContexto;
let intermedioContexto;

async function solicitar(context, ruta, method = 'GET', data, estado = 200) {
  const respuesta = await context.request.fetch(`${api}${ruta}`, {
    method, data, headers: { Origin: configuracion.origenFrontend },
  });
  assert.equal(respuesta.status(), estado, `${method} ${ruta}: ${await respuesta.text()}`);
  return estado === 204 ? undefined : respuesta.json();
}

async function autenticar(usuario) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addCookies([{
    name: NOMBRE_COOKIE, value: sesiones.crearToken(usuario),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Strict',
  }]);
  return context;
}

try {
  const usuarios = (await conexion.request().query(`
    SELECT usuarioId, nombreUsuario, rol, sucursalId, versionSesion,
      CONCAT(nombres, ' ', apellidos) nombreCompleto
    FROM dbo.Usuarios WHERE activo = 1 AND debeCambiarContrasena = 0 AND sucursalId IS NOT NULL
    ORDER BY CASE WHEN rol = 'usuario' THEN 0 ELSE 1 END, usuarioId
  `)).recordset;
  const origen = usuarios[0];
  const destino = usuarios.find(u => u.sucursalId !== origen?.sucursalId && u.rol !== 'usuario');
  const intermedio = usuarios.find(u => u.sucursalId !== origen?.sucursalId && u.sucursalId !== destino?.sucursalId);
  assert.ok(origen && destino, 'Se requiere un usuario de origen y un supervisor o administrador en otra sucursal (receptor final)');
  assert.ok(intermedio, 'Se requiere un receptor en una tercera sucursal');
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  contexto = await autenticar(origen);
  destinoContexto = await autenticar(destino);
  intermedioContexto = await autenticar(intermedio);
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on('pageerror', error => errores.push(error.message));
  pagina.on('response', async response => {
    if (response.url() === `${api}/envios` && response.request().method() === 'POST' && response.status() === 201) {
      envioIds.add((await response.json()).envioId);
    }
  });
  await pagina.goto(configuracion.origenFrontend);
  await pagina.locator('.menu').getByRole('button', { name: 'Paquetes', exact: true }).click();
  const sucursales = await solicitar(contexto, '/sucursales');
  const sucursalDestino = sucursales.find(s => s.sucursalId === destino.sucursalId);
  assert.equal(await pagina.locator('p-select').count(), 0, 'El paquete no solicita ruta');
  for (const [campo, valor] of Object.entries({
    nombreRemitente: 'Prueba operativa temporal', telefonoRemitente: '99990000',
    nombreDestinatario: 'Prueba destino temporal', telefonoDestinatario: '99990001',
    descripcion: 'Facturas de prueba', cantidadPaquetes: '2',
  })) await pagina.locator(`input[formControlName="${campo}"]`).fill(valor);
  const creadoPromise = pagina.waitForResponse(r => r.url() === `${api}/envios` && r.request().method() === 'POST');
  await pagina.getByRole('button', { name: 'Registrar paquete', exact: true }).click();
  const creadoResponse = await creadoPromise;
  assert.equal(creadoResponse.status(), 201, await creadoResponse.text());
  const paquete = await creadoResponse.json();
  envioIds.add(paquete.envioId);
  assert.match(paquete.numeroGuia, /^PA-\d{4}-\d{6}$/);
  assert.equal(paquete.cantidadPaquetes, 2);
  assert.equal(paquete.usuarioQueRegistraId, origen.usuarioId);
  assert.ok(!('puntoOrigenId' in paquete) && !('puntoDestinoId' in paquete));
  const pendiente = await solicitar(contexto, `/envios/guia/${paquete.numeroGuia}`);
  assert.equal(pendiente.puntoOrigen, null);
  assert.equal(pendiente.puntoDestino, null);
  await pagina.locator('.envio-item').filter({ hasText: paquete.numeroGuia }).waitFor();
  await mkdir(evidencias, { recursive: true });
  await pagina.screenshot({ path: join(evidencias, 'paquete.png'), fullPage: true });
  console.log('OK: registro de paquete desde navegador, guia y cantidad');


  await solicitar(contexto, '/envios', 'POST', { ...paquete, cantidadPaquetes: 0 }, 400);
  await solicitar(contexto, '/envios', 'POST', { ...paquete, cantidadPaquetes: 1.5 }, 400);

  await solicitar(contexto, '/recepciones', 'POST', { envioId: paquete.envioId }, 400);
  assert.ok((await solicitar(contexto, '/despachos/paquetes')).some(p => p.envioId === paquete.envioId));
  assert.equal((await solicitar(destinoContexto, '/despachos/paquetes')).some(p => p.envioId === paquete.envioId), destino.rol !== 'usuario');
  const caja = await solicitar(contexto, '/envios', 'POST', { ...paquete, descripcion: 'Caja de prueba', usuarioQueRegistraId: destino.usuarioId }, 201);
  envioIds.add(caja.envioId);
  assert.equal(caja.usuarioQueRegistraId, origen.usuarioId);
  const ajeno = await solicitar(destinoContexto, '/envios', 'POST', { ...paquete, descripcion: 'Paquete ajeno de prueba' }, 201);
  envioIds.add(ajeno.envioId);
  const datosDespacho = { puntoDestinoId: destino.sucursalId, envioIds: [paquete.envioId, caja.envioId] };
  await solicitar(contexto, '/despachos', 'POST', { ...datosDespacho, puntoDestinoId: origen.sucursalId }, 400);
  await solicitar(contexto, '/despachos', 'POST', { ...datosDespacho, puntoDestinoId: 2147483647 }, 400);
  await solicitar(contexto, '/despachos', 'POST', { ...datosDespacho, envioIds: [paquete.envioId, ajeno.envioId] }, 400);
  await solicitar(contexto, '/despachos', 'POST', { ...datosDespacho, envioIds: [paquete.envioId, paquete.envioId] }, 400);
  await solicitar(destinoContexto, `/envios/${paquete.envioId}`, 'PATCH', paquete, 409);
  await solicitar(contexto, `/envios/${paquete.envioId}`, 'PATCH', { ...paquete, descripcion: 'Facturas de prueba revisadas' });
  await solicitar(destinoContexto, `/envios/${ajeno.envioId}`, 'DELETE', undefined, 204);
  assert.ok((await solicitar(contexto, '/despachos/paquetes')).some(p => p.envioId === paquete.envioId));
  console.log('OK: propietario, cantidades, ruta del envio y rechazo atomico de paquetes ajenos');

  await pagina.locator('.menu').getByRole('button', { name: 'Envíos', exact: true }).click();
  assert.equal(await pagina.locator('input[formControlName="placa"]').count(), 0);
  assert.equal(await pagina.locator('input[formControlName="conductor"]').count(), 0);
  await pagina.locator('p-select[formControlName="puntoDestinoId"]').click();
  await pagina.getByRole('option').filter({ hasText: sucursalDestino.nombre }).click();
  await pagina.waitForFunction(() => document.querySelectorAll('#guias-disponibles option').length > 0);
  await pagina.locator('input[formControlName="numeroGuia"]').fill(paquete.numeroGuia);
  await pagina.getByRole('button', { name: 'Agregar', exact: true }).click();
  await pagina.locator('.paquete-disponible').filter({ hasText: caja.numeroGuia }).getByRole('checkbox').check();
  assert.equal(await pagina.locator('.paquete-disponible input:checked').count(), 2);
  await pagina.screenshot({ path: join(evidencias, 'seleccion-paquetes.png'), fullPage: true, animations: 'disabled' });
  const despachoPromise = pagina.waitForResponse(r => r.url() === `${api}/despachos` && r.request().method() === 'POST');
  await pagina.getByRole('button', { name: 'Registrar envío', exact: true }).click();
  const despachoResponse = await despachoPromise;
  assert.equal(despachoResponse.status(), 201, await despachoResponse.text());
  const despacho = await despachoResponse.json();
  assert.ok(!('placa' in despacho));
  assert.ok(!('conductor' in despacho));
  assert.ok(despacho.enPosesion.includes(origen.nombreUsuario));
  assert.equal(despacho.estado, 'despachado');
  assert.ok(despacho.guias.includes(paquete.numeroGuia) && despacho.guias.includes(caja.numeroGuia));
  assert.equal(despacho.puntoOrigenId, origen.sucursalId);
  assert.equal(despacho.puntoDestinoId, destino.sucursalId);
  await pagina.locator('.lista-despachos').getByText(despacho.guias, { exact: true }).waitFor();
  await pagina.screenshot({ path: join(evidencias, 'envio.png'), fullPage: true });

  await pagina.locator('.menu').getByRole('button', { name: 'Seguimiento', exact: true }).click();
  const filtroGuia = pagina.locator('.filtros input[placeholder="Número o últimos dígitos"]');
  await filtroGuia.fill(paquete.numeroGuia.slice(-6));
  const filaPaquete = pagina.locator('.matriz-envios tbody tr').filter({ hasText: paquete.numeroGuia });
  await filaPaquete.waitFor();
  assert.equal(await pagina.locator('.matriz-envios tbody tr').count(), 1);
  await filaPaquete.getByRole('button', { name: paquete.numeroGuia, exact: true }).click();
  await pagina.locator('.consulta-resultado').getByRole('heading', { name: paquete.numeroGuia, exact: true }).waitFor();
  assert.equal(await pagina.locator('.consulta-codigo-barras svg').count(), 1);
  await pagina.getByRole('button', { name: 'Ampliar mapa de trazabilidad' }).click();
  await pagina.locator('.mapa-ampliado').waitFor();
  await pagina.keyboard.press('Escape');
  await pagina.locator('.mapa-ampliado').waitFor({ state: 'hidden' });
  await pagina.locator('.consulta-resultado').waitFor();
  await pagina.keyboard.press('Escape');
  await pagina.locator('.consulta-resultado').waitFor({ state: 'hidden' });
  await pagina.getByRole('tab', { name: 'Envíos', exact: true }).click();
  await pagina.locator('.matriz-envios').getByRole('button', { name: despacho.numeroGuia, exact: true }).waitFor();
  await pagina.locator('.filtros input[placeholder="Número o últimos dígitos"]').fill(despacho.numeroGuia.slice(-6));
  const filaEnvio = pagina.locator('.matriz-envios tbody tr').filter({ hasText: despacho.numeroGuia });
  assert.equal(await filaEnvio.count(), 1);
  await filaEnvio.getByRole('button', { name: despacho.numeroGuia, exact: true }).click();
  await pagina.locator('.consulta-resultado').getByRole('heading', { name: despacho.numeroGuia, exact: true }).waitFor();
  await pagina.keyboard.press('Escape');
  await pagina.locator('.consulta-resultado').waitFor({ state: 'hidden' });
  await pagina.screenshot({ path: join(evidencias, 'seguimiento.png'), fullPage: true, animations: 'disabled' });
  console.log('OK: seguimiento de paquetes y envios, filtros, detalle, codigo de barras, mapa y tecla Escape');

  await solicitar(contexto, '/despachos', 'POST', {
    puntoDestinoId: destino.sucursalId,
    envioIds: [paquete.envioId],
  }, 400);
  assert.ok(!(await solicitar(contexto, '/despachos/paquetes')).some(p => p.envioId === paquete.envioId));
  console.log('OK: envio desde navegador y rechazo de despacho duplicado');

  await solicitar(contexto, '/recepciones', 'POST', { envioId: paquete.envioId }, 400);
  await solicitar(contexto, `/envios/${paquete.envioId}`, 'PATCH', paquete, 409);
  await solicitar(contexto, `/envios/${paquete.envioId}`, 'DELETE', undefined, 409);
  assert.ok((await solicitar(destinoContexto, '/recepciones/envios')).some(p => p.envioId === paquete.envioId));
  await solicitar(intermedioContexto, '/recepciones/lote', 'POST', { envioIds: [paquete.envioId, 2147483647] }, 400);
  assert.equal((await solicitar(contexto, `/envios/guia/${paquete.numeroGuia}`)).usuarioEnPosesionId, origen.usuarioId);
  assert.ok(!(await solicitar(intermedioContexto, '/seguimiento/recibidos')).some(p => p.envioId === paquete.envioId));

  const paginaIntermedia = await intermedioContexto.newPage();
  paginaIntermedia.on('pageerror', error => errores.push(error.message));
  await paginaIntermedia.goto(configuracion.origenFrontend);
  await paginaIntermedia.locator('.menu').getByRole('button', { name: 'Recepciones', exact: true }).click();
  for (const p of [paquete, caja]) {
    await paginaIntermedia.locator('input[name="guia"]').fill(p.numeroGuia);
    await paginaIntermedia.getByRole('button', { name: 'Agregar', exact: true }).click();
    await paginaIntermedia.locator('.lote').getByText(p.numeroGuia, { exact: true }).waitFor();
  }
  const recepcionIntermedia = paginaIntermedia.waitForResponse(r => r.url() === `${api}/recepciones/lote` && r.request().method() === 'POST');
  await paginaIntermedia.getByRole('button', { name: 'Registrar recepciones', exact: true }).click();
  const recepcionRespuesta = await recepcionIntermedia;
  assert.equal(recepcionRespuesta.status(), 201);
  assert.ok((await recepcionRespuesta.json()).every(r => r.usuarioRecibeId === intermedio.usuarioId && !r.entregaFinal));
  const enTransito = await solicitar(contexto, `/envios/guia/${paquete.numeroGuia}`);
  assert.equal(enTransito.usuarioEnPosesionId, intermedio.usuarioId);
  assert.equal(enTransito.estadoActual, 'en_transito');
  await solicitar(intermedioContexto, '/recepciones', 'POST', { envioId: paquete.envioId }, 400);
  await paginaIntermedia.locator('.menu').getByRole('button', { name: 'Envíos', exact: true }).click();
  const tarjeta = paginaIntermedia.locator('.lista-despachos article').filter({ hasText: despacho.guias });
  await tarjeta.getByText(`En posesión de: ${intermedio.nombreCompleto} (${intermedio.nombreUsuario})`, { exact: true }).waitFor();
  await paginaIntermedia.screenshot({ path: join(evidencias, 'posesion-intermedia.png'), fullPage: true, animations: 'disabled' });
  await paginaIntermedia.setViewportSize({ width: 390, height: 844 });
  await paginaIntermedia.screenshot({ path: join(evidencias, 'posesion-intermedia-movil.png'), fullPage: true, animations: 'disabled' });

  assert.equal((await solicitar(contexto, '/despachos')).find(d => d.despachoId === despacho.despachoId).estado, 'despachado');
  assert.ok(!(await solicitar(intermedioContexto, '/despachos/paquetes')).some(p => p.envioId === paquete.envioId));
  await solicitar(intermedioContexto, '/despachos', 'POST', {
    puntoDestinoId: destino.sucursalId,
    envioIds: [paquete.envioId, caja.envioId],
  }, 400);
  console.log('OK: posesion intermedia sin cerrar el envio ni permitir un segundo envio del paquete');

  const final = await solicitar(destinoContexto, '/recepciones', 'POST', { envioId: paquete.envioId }, 201);
  assert.equal(final.entregaFinal, true);
  assert.equal((await solicitar(contexto, '/despachos')).find(d => d.despachoId === despacho.despachoId).estado, 'despachado');
  await solicitar(destinoContexto, '/recepciones', 'POST', { envioId: paquete.envioId }, 400);
  await solicitar(destinoContexto, '/recepciones', 'POST', { envioId: caja.envioId }, 201);
  const seguimiento = await solicitar(contexto, `/envios/guia/${paquete.numeroGuia}`);
  assert.equal(seguimiento.estadoActual, 'recibido');
  assert.equal(seguimiento.usuarioEnPosesionId, destino.usuarioId);
  assert.equal(seguimiento.puntoOrigen, despacho.puntoOrigen);
  assert.equal(seguimiento.puntoDestino, despacho.puntoDestino);
  assert.equal((await solicitar(contexto, '/despachos')).find(d => d.despachoId === despacho.despachoId).estado, 'recibido');
  const historial = await solicitar(contexto, `/envios/guia/${paquete.numeroGuia}/historial`);
  assert.deepEqual(historial.movimientos.map(m => m.tipo), ['registro', 'envio', 'recepcion_en_transito', 'entrega_final']);
  console.log('OK: recepcion final, seguimiento y cierre del envio');

  const cargaCompleta = [];
  for (const descripcion of ['Teclado para recepción de envío', 'Documentos para recepción de envío']) {
    const registro = await solicitar(contexto, '/envios', 'POST', { ...paquete, descripcion }, 201);
    envioIds.add(registro.envioId);
    cargaCompleta.push(registro);
  }
  const envioCompleto = await solicitar(contexto, '/despachos', 'POST', {
    puntoDestinoId: destino.sucursalId,
    envioIds: cargaCompleta.map(registro => registro.envioId),
  }, 201);
  assert.match(envioCompleto.numeroGuia, /^EN-\d{4}-\d{6,10}$/);
  assert.equal((await solicitar(contexto, `/despachos/guia/${envioCompleto.numeroGuia}`)).despachoId, envioCompleto.despachoId);
  const paginaDestino = await destinoContexto.newPage();
  paginaDestino.on('pageerror', error => errores.push(error.message));
  await paginaDestino.goto(configuracion.origenFrontend);
  await paginaDestino.locator('.menu').getByRole('button', { name: 'Recepciones', exact: true }).click();
  await paginaDestino.getByRole('tab', { name: 'Envíos', exact: true }).click();
  await paginaDestino.locator('input[name="guia"]').fill(envioCompleto.numeroGuia);
  await paginaDestino.getByRole('button', { name: 'Agregar', exact: true }).click();
  await paginaDestino.locator('.lote').getByText(envioCompleto.numeroGuia, { exact: true }).waitFor();
  const recepcionEnvio = paginaDestino.waitForResponse(r =>
    r.url() === `${api}/recepciones/despachos/lote` && r.request().method() === 'POST');
  await paginaDestino.getByRole('button', { name: 'Registrar recepciones', exact: true }).click();
  const respuestaEnvio = await recepcionEnvio;
  assert.equal(respuestaEnvio.status(), 201, await respuestaEnvio.text());
  const confirmaciones = await respuestaEnvio.json();
  assert.equal(confirmaciones.length, 1);
  assert.equal(confirmaciones[0].despachoId, envioCompleto.despachoId);
  assert.equal(confirmaciones[0].cantidadPaquetes, cargaCompleta.reduce((total, registro) => total + registro.cantidadPaquetes, 0));
  assert.equal(confirmaciones[0].entregaFinal, true);
  assert.ok((await solicitar(destinoContexto, '/seguimiento/despachos/recibidos'))
    .some(registro => registro.despachoId === envioCompleto.despachoId));
  assert.ok((await solicitar(destinoContexto, '/recepciones/despachos'))
    .some(registro => registro.despachoId === envioCompleto.despachoId));
  assert.equal((await solicitar(contexto, '/despachos')).find(d => d.despachoId === envioCompleto.despachoId).estado, 'recibido');
  for (const registro of cargaCompleta) {
    const recibido = await solicitar(contexto, `/envios/guia/${registro.numeroGuia}`);
    assert.equal(recibido.estadoActual, 'recibido');
    assert.equal(recibido.usuarioEnPosesionId, destino.usuarioId);
  }
  await solicitar(destinoContexto, '/recepciones/despachos/lote', 'POST', { despachoIds: [envioCompleto.despachoId] }, 400);
  await paginaDestino.screenshot({ path: join(evidencias, 'recepcion-envio-completo.png'), fullPage: true, animations: 'disabled' });
  await paginaDestino.locator('.menu').getByRole('button', { name: 'Seguimiento', exact: true }).click();
  await paginaDestino.getByRole('tab', { name: 'Envíos', exact: true }).click();
  await paginaDestino.getByRole('button', { name: 'Recibidos', exact: true }).click();
  await paginaDestino.locator('.filtros input[placeholder="Número o últimos dígitos"]').fill(envioCompleto.numeroGuia);
  await paginaDestino.locator('.filtros select').selectOption('recibido');
  const envioRecibido = paginaDestino.locator('.matriz-envios tbody tr').filter({ hasText: envioCompleto.numeroGuia });
  await envioRecibido.waitFor();
  assert.equal(await envioRecibido.count(), 1);
  await paginaDestino.screenshot({ path: join(evidencias, 'seguimiento-recibidos.png'), fullPage: true, animations: 'disabled' });
  await paginaDestino.close();
  console.log('OK: recepcion de envio por guia, confirmacion, seguimiento recibido y bloqueo de duplicados');

  const simultaneo = await solicitar(contexto, '/envios', 'POST', { ...paquete, descripcion: 'Prueba concurrencia' }, 201);
  envioIds.add(simultaneo.envioId);
  const respuestas = await Promise.all([1, 2].map(() => contexto.request.post(`${api}/despachos`, {
    headers: { Origin: configuracion.origenFrontend },
    data: { ...datosDespacho, envioIds: [simultaneo.envioId] },
  })));
  assert.deepEqual(respuestas.map(r => r.status()).sort(), [201, 400], 'Solo un envio puede contener el mismo paquete');
  console.log('OK: proteccion frente a dos envios simultaneos del mismo paquete');

  const entregaEnBodega = await solicitar(contexto, '/envios', 'POST', {
    ...paquete,
    descripcion: 'Prueba de entrega al encargado de transporte',
  }, 201);
  envioIds.add(entregaEnBodega.envioId);
  assert.ok((await solicitar(intermedioContexto, '/recepciones/envios')).some(p => p.envioId === entregaEnBodega.envioId));
  const recibidoEnBodega = await solicitar(intermedioContexto, '/recepciones', 'POST', {
    envioId: entregaEnBodega.envioId,
  }, 201);
  assert.equal(recibidoEnBodega.entregaFinal, false);
  const pendienteDeCamion = await solicitar(contexto, `/envios/guia/${entregaEnBodega.numeroGuia}`);
  assert.equal(pendienteDeCamion.estadoActual, 'registrado');
  assert.equal(pendienteDeCamion.usuarioEnPosesionId, intermedio.usuarioId);
  assert.ok((await solicitar(intermedioContexto, '/despachos/paquetes')).some(p => p.envioId === entregaEnBodega.envioId));
  const camionDesdeBodega = await solicitar(intermedioContexto, '/despachos', 'POST', {
    puntoDestinoId: destino.sucursalId,
    envioIds: [entregaEnBodega.envioId],
  }, 201);
  await solicitar(destinoContexto, '/recepciones', 'POST', { envioId: entregaEnBodega.envioId }, 201);
  assert.equal((await solicitar(intermedioContexto, '/despachos')).find(d => d.despachoId === camionDesdeBodega.despachoId).estado, 'recibido');
  assert.equal((await solicitar(contexto, `/envios/guia/${entregaEnBodega.numeroGuia}`)).estadoActual, 'recibido');
  console.log('OK: entrega en bodega antes del primer camion, despacho y recepcion final');

  await pagina.reload();
  await pagina.locator('.menu').getByRole('button', { name: 'Envíos', exact: true }).click();
  await pagina.locator('.lista-despachos article').filter({ hasText: despacho.guias })
    .getByText(`En posesión de: ${destino.nombreCompleto} (${destino.nombreUsuario})`, { exact: true }).waitFor();
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.screenshot({ path: join(evidencias, 'envio-movil.png'), fullPage: true, animations: 'disabled' });
  assert.deepEqual(errores, [], 'Errores JavaScript del navegador');
  console.log(`Evidencias: ${evidencias}`);
} finally {
  await contexto?.close();
  await destinoContexto?.close();
  await intermedioContexto?.close();
  await browser?.close();
  for (const envioId of envioIds) {
    await conexion.request().input('envioId', sql.Int, envioId).query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      DECLARE @despachos TABLE (id INT);
      INSERT @despachos SELECT despachoId FROM dbo.DespachoPaquetes WHERE envioId = @envioId;
      DELETE dbo.RecepcionesEnvio WHERE envioId = @envioId;
      UPDATE dbo.RecepcionesEnvio SET recepcionDespachoId=NULL
      WHERE recepcionDespachoId IN (
        SELECT recepcionId FROM dbo.RecepcionesDespacho WHERE despachoId IN (SELECT id FROM @despachos)
      );
      DELETE dbo.RecepcionesDespacho WHERE despachoId IN (SELECT id FROM @despachos);
      DELETE dbo.DespachoPaquetes WHERE envioId = @envioId;
      DELETE dbo.Despachos WHERE despachoId IN (SELECT id FROM @despachos)
        AND NOT EXISTS (SELECT 1 FROM dbo.DespachoPaquetes p WHERE p.despachoId = dbo.Despachos.despachoId);
      DELETE dbo.Envios WHERE envioId = @envioId;
      COMMIT;
    `);
  }
  await conexion.close();
  console.log('Registros temporales eliminados');
}

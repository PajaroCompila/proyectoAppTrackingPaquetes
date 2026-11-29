USE TrackingPaquetes;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Se conservan las columnas anteriores como datos historicos.
-- Las rutas operativas se consultan exclusivamente desde dbo.Despachos.
ALTER TABLE dbo.Envios ALTER COLUMN puntoOrigenId INT NULL;
ALTER TABLE dbo.Envios ALTER COLUMN puntoDestinoId INT NULL;
-- En el flujo anterior recibir en origen marcaba el paquete en transito.
UPDATE e SET estadoActual='registrado'
FROM dbo.Envios e
WHERE e.estadoActual='en_transito'
  AND NOT EXISTS (SELECT 1 FROM dbo.DespachoPaquetes dp WHERE dp.envioId=e.envioId);
COMMIT;
GO

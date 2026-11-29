USE TrackingPaquetes;
GO
-- La placa deja de utilizarse; se conservan los valores historicos.
ALTER TABLE dbo.Despachos ALTER COLUMN placa VARCHAR(15) NULL;
GO

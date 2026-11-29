USE TrackingPaquetes;
GO
ALTER TABLE dbo.Despachos ALTER COLUMN conductor NVARCHAR(120) NULL;
IF COL_LENGTH('dbo.Envios', 'usuarioEnPosesionId') IS NULL
  ALTER TABLE dbo.Envios ADD usuarioEnPosesionId INT NULL
    CONSTRAINT FK_Envios_posesion REFERENCES dbo.Usuarios(usuarioId);
GO
-- Conserva la posesion existente al volver a ejecutar la migracion.
UPDATE e SET usuarioEnPosesionId=COALESCE(r.usuarioRecibeId,d.usuarioDespachaId,e.usuarioQueRegistraId)
FROM dbo.Envios e
OUTER APPLY (
  SELECT TOP(1) d.usuarioDespachaId,d.fechaSalida FROM dbo.DespachoPaquetes dp
  JOIN dbo.Despachos d ON d.despachoId=dp.despachoId
  WHERE dp.envioId=e.envioId ORDER BY d.despachoId DESC
) d
OUTER APPLY (
  SELECT TOP(1) r.usuarioRecibeId FROM dbo.RecepcionesEnvio r
  WHERE r.envioId=e.envioId
    AND (d.fechaSalida IS NULL OR r.fechaRecepcion>=d.fechaSalida OR e.estadoActual='recibido')
  ORDER BY r.recepcionId DESC
) r
WHERE e.usuarioEnPosesionId IS NULL;
GO

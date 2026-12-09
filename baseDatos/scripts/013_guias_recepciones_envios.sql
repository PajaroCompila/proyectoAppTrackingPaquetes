SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
USE TrackingPaquetes;
GO
IF COL_LENGTH('dbo.Despachos','numeroGuia') IS NULL
  ALTER TABLE dbo.Despachos ADD numeroGuia AS (
    'EN-' + CONVERT(VARCHAR(4), DATEPART(YEAR,fechaSalida)) + '-' +
    CASE WHEN despachoId < 1000000 THEN RIGHT('000000'+CONVERT(VARCHAR(10),despachoId),6)
      ELSE CONVERT(VARCHAR(10),despachoId) END
  ) PERSISTED;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.Despachos') AND name='UQ_Despachos_numeroGuia')
  CREATE UNIQUE INDEX UQ_Despachos_numeroGuia ON dbo.Despachos(numeroGuia);
IF OBJECT_ID('dbo.RecepcionesDespacho','U') IS NULL
  CREATE TABLE dbo.RecepcionesDespacho (
    recepcionId INT IDENTITY(1,1) PRIMARY KEY,
    despachoId INT NOT NULL REFERENCES dbo.Despachos(despachoId),
    usuarioRecibeId INT NOT NULL REFERENCES dbo.Usuarios(usuarioId),
    entregaFinal BIT NOT NULL,
    cantidadPaquetes INT NOT NULL,
    fechaRecepcion DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
GO
IF COL_LENGTH('dbo.RecepcionesEnvio','recepcionDespachoId') IS NULL
  ALTER TABLE dbo.RecepcionesEnvio ADD recepcionDespachoId INT NULL
    REFERENCES dbo.RecepcionesDespacho(recepcionId);
GO

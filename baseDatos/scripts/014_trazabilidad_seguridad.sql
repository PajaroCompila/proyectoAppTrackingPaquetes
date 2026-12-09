SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
USE TrackingPaquetes;
GO
SET QUOTED_IDENTIFIER ON;
GO
-- Las recepciones forman parte del historial y no se eliminan junto con el paquete.
DECLARE @restriccionRecepciones SYSNAME = (
  SELECT fk.name FROM sys.foreign_keys fk
  WHERE fk.parent_object_id = OBJECT_ID('dbo.RecepcionesEnvio')
    AND fk.referenced_object_id = OBJECT_ID('dbo.Envios')
    AND fk.delete_referential_action = 1);
IF @restriccionRecepciones IS NOT NULL
BEGIN
  EXEC('ALTER TABLE dbo.RecepcionesEnvio DROP CONSTRAINT ' + @restriccionRecepciones);
  ALTER TABLE dbo.RecepcionesEnvio WITH CHECK ADD CONSTRAINT FK_RecepcionesEnvio_Envio
    FOREIGN KEY (envioId) REFERENCES dbo.Envios(envioId);
END;
GO
-- Precision suficiente para distinguir movimientos registrados en el mismo segundo.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Envios') AND name = 'fechaCreacion' AND scale < 7)
  ALTER TABLE dbo.Envios ALTER COLUMN fechaCreacion DATETIME2(7) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.RecepcionesEnvio') AND name = 'fechaRecepcion' AND scale < 7)
  ALTER TABLE dbo.RecepcionesEnvio ALTER COLUMN fechaRecepcion DATETIME2(7) NOT NULL;
GO
-- Secuencia unica para ordenar de forma determinista todos los movimientos.
IF OBJECT_ID('dbo.SecuenciaMovimientos', 'SO') IS NULL
  CREATE SEQUENCE dbo.SecuenciaMovimientos AS BIGINT START WITH 1 INCREMENT BY 1;
GO
IF OBJECT_ID('dbo.AnulacionesPaquete', 'U') IS NULL
  CREATE TABLE dbo.AnulacionesPaquete (
    anulacionId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AnulacionesPaquete PRIMARY KEY,
    envioId INT NOT NULL CONSTRAINT FK_AnulacionesPaquete_Envio REFERENCES dbo.Envios(envioId),
    usuarioAnulaId INT NOT NULL CONSTRAINT FK_AnulacionesPaquete_Usuario REFERENCES dbo.Usuarios(usuarioId),
    estadoAnterior VARCHAR(20) NOT NULL,
    motivo NVARCHAR(250) NOT NULL CONSTRAINT CK_AnulacionesPaquete_motivo CHECK (LEN(LTRIM(RTRIM(motivo))) > 0),
    fechaAnulacion DATETIME2(7) NOT NULL CONSTRAINT DF_AnulacionesPaquete_fecha DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT UQ_AnulacionesPaquete_envio UNIQUE (envioId)
  );
GO
DECLARE @tablas TABLE (tabla SYSNAME);
INSERT @tablas VALUES ('Envios'), ('Despachos'), ('RecepcionesEnvio'), ('RecepcionesDespacho'), ('AnulacionesPaquete');
DECLARE @tabla SYSNAME, @sql NVARCHAR(MAX);
DECLARE cursorTablas CURSOR LOCAL FAST_FORWARD FOR SELECT tabla FROM @tablas;
OPEN cursorTablas;
FETCH NEXT FROM cursorTablas INTO @tabla;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF COL_LENGTH('dbo.' + @tabla, 'ordenEvento') IS NULL
  BEGIN
    SET @sql = N'ALTER TABLE dbo.' + QUOTENAME(@tabla) + N' ADD ordenEvento BIGINT NOT NULL CONSTRAINT '
      + QUOTENAME('DF_' + @tabla + '_ordenEvento') + N' DEFAULT (NEXT VALUE FOR dbo.SecuenciaMovimientos) WITH VALUES;';
    EXEC sp_executesql @sql;
  END;
  FETCH NEXT FROM cursorTablas INTO @tabla;
END;
CLOSE cursorTablas;
DEALLOCATE cursorTablas;
GO
-- Los movimientos anteriores se numeran segun su fecha y el orden logico del flujo.
IF NOT EXISTS (SELECT 1 FROM sys.extended_properties WHERE name = 'ordenEventoInicializado' AND major_id = OBJECT_ID('dbo.Envios') AND minor_id = 0)
BEGIN
  SET XACT_ABORT ON;
  BEGIN TRANSACTION;
  WITH movimientos AS (
    SELECT 'Envios' tabla, envioId id, fechaCreacion fecha, 0 prioridad FROM dbo.Envios
    UNION ALL SELECT 'Despachos', despachoId, fechaSalida, 1 FROM dbo.Despachos
    UNION ALL SELECT 'RecepcionesDespacho', recepcionId, fechaRecepcion, 2 FROM dbo.RecepcionesDespacho
    UNION ALL SELECT 'RecepcionesEnvio', recepcionId, fechaRecepcion, 3 FROM dbo.RecepcionesEnvio
    UNION ALL SELECT 'AnulacionesPaquete', anulacionId, fechaAnulacion, 4 FROM dbo.AnulacionesPaquete
  ), numerados AS (
    SELECT tabla, id, ROW_NUMBER() OVER (ORDER BY fecha, prioridad, id) orden FROM movimientos
  )
  SELECT * INTO #ordenMovimientos FROM numerados;
  UPDATE e SET ordenEvento = o.orden FROM dbo.Envios e JOIN #ordenMovimientos o ON o.tabla = 'Envios' AND o.id = e.envioId;
  UPDATE d SET ordenEvento = o.orden FROM dbo.Despachos d JOIN #ordenMovimientos o ON o.tabla = 'Despachos' AND o.id = d.despachoId;
  UPDATE r SET ordenEvento = o.orden FROM dbo.RecepcionesDespacho r JOIN #ordenMovimientos o ON o.tabla = 'RecepcionesDespacho' AND o.id = r.recepcionId;
  UPDATE r SET ordenEvento = o.orden FROM dbo.RecepcionesEnvio r JOIN #ordenMovimientos o ON o.tabla = 'RecepcionesEnvio' AND o.id = r.recepcionId;
  UPDATE a SET ordenEvento = o.orden FROM dbo.AnulacionesPaquete a JOIN #ordenMovimientos o ON o.tabla = 'AnulacionesPaquete' AND o.id = a.anulacionId;
  DECLARE @siguiente BIGINT = ISNULL((SELECT MAX(orden) FROM #ordenMovimientos), 0) + 1;
  DECLARE @reinicio NVARCHAR(200) = N'ALTER SEQUENCE dbo.SecuenciaMovimientos RESTART WITH ' + CAST(@siguiente AS NVARCHAR(20));
  EXEC sp_executesql @reinicio;
  EXEC sp_addextendedproperty @name = N'ordenEventoInicializado', @value = N'1', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'Envios';
  COMMIT;
END;
GO
-- Version de sesion: al incrementarse invalida los tokens emitidos anteriormente.
IF COL_LENGTH('dbo.Usuarios', 'versionSesion') IS NULL
  ALTER TABLE dbo.Usuarios ADD versionSesion INT NOT NULL CONSTRAINT DF_Usuarios_versionSesion DEFAULT (0);
GO
IF OBJECT_ID('dbo.AuditoriaAdministrativa', 'U') IS NULL
  CREATE TABLE dbo.AuditoriaAdministrativa (
    auditoriaId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AuditoriaAdministrativa PRIMARY KEY,
    usuarioActorId INT NOT NULL CONSTRAINT FK_Auditoria_Actor REFERENCES dbo.Usuarios(usuarioId),
    accion VARCHAR(40) NOT NULL,
    entidad VARCHAR(30) NOT NULL,
    entidadId INT NOT NULL,
    detalle NVARCHAR(500) NULL,
    fechaAccion DATETIME2(7) NOT NULL CONSTRAINT DF_Auditoria_fecha DEFAULT (SYSUTCDATETIME())
  );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Auditoria_fecha' AND object_id = OBJECT_ID('dbo.AuditoriaAdministrativa'))
  CREATE INDEX IX_Auditoria_fecha ON dbo.AuditoriaAdministrativa(fechaAccion DESC);
GO
-- Ultima defensa: ninguna actualizacion puede dejar el sistema sin administradores activos.
CREATE OR ALTER TRIGGER dbo.TR_Usuarios_ConservarAdministrador ON dbo.Usuarios
AFTER UPDATE, DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted WHERE rol = 'administrador' AND activo = 1)
    AND NOT EXISTS (SELECT 1 FROM dbo.Usuarios WITH (UPDLOCK, HOLDLOCK) WHERE rol = 'administrador' AND activo = 1)
    THROW 50010, 'Debe existir al menos un administrador activo', 1;
END;
GO

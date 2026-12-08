-- Restaura un respaldo en una base de datos separada y compara la cantidad
-- de filas de cada tabla con la base original. No modifica la base original.
-- Variables de sqlcmd: ARCHIVO, BASE_ORIGINAL y BASE_RESTAURADA.
SET NOCOUNT ON;

DECLARE @archivo nvarchar(400) = N'$(ARCHIVO)';
DECLARE @origen sysname = N'$(BASE_ORIGINAL)';
DECLARE @destino sysname = N'$(BASE_RESTAURADA)';

IF @destino = @origen
    THROW 50001, N'La base restaurada debe ser distinta de la original.', 1;

DECLARE @archivos TABLE (
    LogicalName nvarchar(128), PhysicalName nvarchar(260), [Type] char(1), FileGroupName nvarchar(128),
    Size numeric(20, 0), MaxSize numeric(20, 0), FileId bigint, CreateLSN numeric(25, 0), DropLSN numeric(25, 0),
    UniqueId uniqueidentifier, ReadOnlyLSN numeric(25, 0), ReadWriteLSN numeric(25, 0), BackupSizeInBytes bigint,
    SourceBlockSize int, FileGroupId int, LogGroupGUID uniqueidentifier, DifferentialBaseLSN numeric(25, 0),
    DifferentialBaseGUID uniqueidentifier, IsReadOnly bit, IsPresent bit, TDEThumbprint varbinary(32), SnapshotUrl nvarchar(360)
);
INSERT INTO @archivos EXEC (N'RESTORE FILELISTONLY FROM DISK = N''' + @archivo + N'''');

DECLARE @mover nvarchar(max) = N'';
SELECT @mover += N', MOVE N''' + LogicalName + N''' TO N''/var/opt/mssql/data/' + @destino
    + CASE [Type] WHEN 'L' THEN N'_log.ldf' ELSE N'_' + CAST(FileId AS nvarchar(10)) + N'.mdf' END + N''''
FROM @archivos;

IF DB_ID(@destino) IS NOT NULL
    EXEC (N'ALTER DATABASE [' + @destino + N'] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [' + @destino + N'];');

PRINT N'Restaurando ' + @archivo + N' en ' + @destino + N'...';
EXEC (N'RESTORE DATABASE [' + @destino + N'] FROM DISK = N''' + @archivo + N''' WITH CHECKSUM, RECOVERY' + @mover);

PRINT N'Comprobando la integridad física y lógica de la base restaurada...';
EXEC (N'DBCC CHECKDB ([' + @destino + N']) WITH NO_INFOMSGS');

PRINT N'Comparando filas por tabla (original contra restaurada):';
DECLARE @consulta nvarchar(max) = N'';
SELECT @consulta += CASE WHEN @consulta = N'' THEN N'' ELSE N' UNION ALL ' END
    + N'SELECT N''' + t.name + N''' AS tabla, (SELECT COUNT_BIG(*) FROM [' + @origen + N'].dbo.[' + t.name
    + N']) AS filasOriginal, (SELECT COUNT_BIG(*) FROM [' + @destino + N'].dbo.[' + t.name + N']) AS filasRestauradas'
FROM sys.tables AS t
WHERE t.schema_id = SCHEMA_ID(N'dbo') AND t.is_ms_shipped = 0;

EXEC (N'SELECT CAST(tabla AS nvarchar(30)) AS tabla, filasOriginal, filasRestauradas, '
    + N'CASE WHEN filasOriginal = filasRestauradas THEN N''si'' ELSE N''NO'' END AS coincide FROM ('
    + @consulta + N') AS comparacion ORDER BY tabla');

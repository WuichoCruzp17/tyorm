-- Run as a database administrator, connected to the disposable tyorm_test database.
-- Replace REPLACE_WITH_TEST_USER with the existing database user used by integration tests.
-- This script only grants permissions; it does not create a login or revoke existing grants.
USE [tyorm_test];
GO

SET NOCOUNT ON;

DECLARE @testUser sysname = N'REPLACE_WITH_TEST_USER';
DECLARE @testSchema sysname = N'tyorm_tests';
DECLARE @principalId int;
DECLARE @loginName sysname;
DECLARE @quotedUser nvarchar(258);
DECLARE @quotedSchema nvarchar(258);
DECLARE @testSchemaId int;

IF DB_NAME() <> N'tyorm_test'
BEGIN
    ;THROW 51000, 'Refusing to grant SQL Server test permissions outside tyorm_test.', 1;
END;

IF @testUser = N'REPLACE_WITH_TEST_USER'
BEGIN
    ;THROW 51000, 'Replace REPLACE_WITH_TEST_USER with the existing database user.', 1;
END;

SET @principalId = DATABASE_PRINCIPAL_ID(@testUser);

IF @principalId IS NULL
BEGIN
    ;THROW 51000, 'The SQL Server test database user does not exist.', 1;
END;

IF IS_ROLEMEMBER(N'db_owner', @testUser) = 1
    OR IS_ROLEMEMBER(N'db_ddladmin', @testUser) = 1
    OR IS_ROLEMEMBER(N'db_securityadmin', @testUser) = 1
    OR IS_ROLEMEMBER(N'db_accessadmin', @testUser) = 1
    OR IS_ROLEMEMBER(N'db_datareader', @testUser) = 1
    OR IS_ROLEMEMBER(N'db_datawriter', @testUser) = 1
BEGIN
    ;THROW 51000, 'The SQL Server test user must not belong to broad fixed database roles.', 1;
END;

SELECT @loginName = SUSER_SNAME(sid)
FROM sys.database_principals
WHERE principal_id = @principalId;

IF @loginName IS NOT NULL AND IS_SRVROLEMEMBER(N'sysadmin', @loginName) = 1
BEGIN
    ;THROW 51000, 'The SQL Server test user must not be a sysadmin.', 1;
END;

SET @quotedUser = QUOTENAME(@testUser);
SET @quotedSchema = QUOTENAME(@testSchema);
SET @testSchemaId = SCHEMA_ID(@testSchema);

IF EXISTS (
    SELECT 1
    FROM sys.database_permissions
    WHERE grantee_principal_id = @principalId
      AND state IN ('G', 'W')
      AND (
          (
              class = 0
              AND permission_name IN (
                  N'CONTROL',
                  N'ALTER',
                  N'CREATE SCHEMA',
                  N'ALTER ANY SCHEMA',
                  N'ALTER ANY USER',
                  N'ALTER ANY ROLE',
                  N'TAKE OWNERSHIP'
              )
          )
          OR (
              class = 3
              AND (@testSchemaId IS NULL OR major_id <> @testSchemaId)
              AND permission_name IN (N'CONTROL', N'ALTER', N'TAKE OWNERSHIP')
          )
      )
)
BEGIN
    ;THROW 51000, 'The SQL Server test user has broad direct database or schema permissions.', 1;
END;

IF @testSchemaId IS NULL
    EXEC (N'CREATE SCHEMA ' + @quotedSchema + N' AUTHORIZATION [dbo]');

EXEC (N'GRANT CREATE TABLE TO ' + @quotedUser);
EXEC (N'GRANT ALTER ON SCHEMA::' + @quotedSchema + N' TO ' + @quotedUser);
EXEC (
    N'GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::' +
    @quotedSchema + N' TO ' + @quotedUser
);

SELECT
    DB_NAME() AS database_name,
    @testUser AS test_user,
    @testSchema AS test_schema,
    permission_name,
    state_desc,
    CASE
        WHEN major_id = 0 THEN N'DATABASE'
        ELSE SCHEMA_NAME(major_id)
    END AS permission_scope
FROM sys.database_permissions
WHERE grantee_principal_id = @principalId
ORDER BY permission_scope, permission_name;

-- Confirm effective permissions as the test user before enabling database integrations.
-- In a separate session, run:
-- EXECUTE AS USER = N'REPLACE_WITH_TEST_USER';
-- SELECT * FROM sys.fn_my_permissions(NULL, N'DATABASE');
-- SELECT * FROM sys.fn_my_permissions(N'tyorm_tests', N'SCHEMA');
-- REVERT;

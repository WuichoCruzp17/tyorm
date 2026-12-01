-- Read-only diagnostic. Run connected as the SQL Server test account in tyorm_test.
SET NOCOUNT ON;

SELECT
    DB_NAME() AS database_name,
    SUSER_SNAME() AS login_name,
    USER_NAME() AS database_user,
    ORIGINAL_LOGIN() AS original_login,
    SCHEMA_ID(N'tyorm_tests') AS tyorm_tests_schema_id;

SELECT role_scope, role_name, is_member
FROM (VALUES
    (N'SERVER', N'sysadmin', IS_SRVROLEMEMBER(N'sysadmin')),
    (N'SERVER', N'serveradmin', IS_SRVROLEMEMBER(N'serveradmin')),
    (N'SERVER', N'securityadmin', IS_SRVROLEMEMBER(N'securityadmin')),
    (N'SERVER', N'processadmin', IS_SRVROLEMEMBER(N'processadmin')),
    (N'SERVER', N'setupadmin', IS_SRVROLEMEMBER(N'setupadmin')),
    (N'SERVER', N'bulkadmin', IS_SRVROLEMEMBER(N'bulkadmin')),
    (N'SERVER', N'diskadmin', IS_SRVROLEMEMBER(N'diskadmin')),
    (N'SERVER', N'dbcreator', IS_SRVROLEMEMBER(N'dbcreator')),
    (N'DATABASE', N'db_owner', IS_ROLEMEMBER(N'db_owner')),
    (N'DATABASE', N'db_ddladmin', IS_ROLEMEMBER(N'db_ddladmin')),
    (N'DATABASE', N'db_securityadmin', IS_ROLEMEMBER(N'db_securityadmin')),
    (N'DATABASE', N'db_accessadmin', IS_ROLEMEMBER(N'db_accessadmin')),
    (N'DATABASE', N'db_datareader', IS_ROLEMEMBER(N'db_datareader')),
    (N'DATABASE', N'db_datawriter', IS_ROLEMEMBER(N'db_datawriter')),
    (N'DATABASE', N'db_backupoperator', IS_ROLEMEMBER(N'db_backupoperator')),
    (N'DATABASE', N'db_denydatareader', IS_ROLEMEMBER(N'db_denydatareader')),
    (N'DATABASE', N'db_denydatawriter', IS_ROLEMEMBER(N'db_denydatawriter'))
) AS role_memberships(role_scope, role_name, is_member)
ORDER BY role_scope, role_name;

SELECT
    HAS_PERMS_BY_NAME(DB_NAME(), N'DATABASE', N'CREATE TABLE') AS can_create_table,
    HAS_PERMS_BY_NAME(N'tyorm_tests', N'SCHEMA', N'ALTER') AS can_alter_tyorm_tests,
    HAS_PERMS_BY_NAME(N'tyorm_tests', N'SCHEMA', N'SELECT') AS can_select_tyorm_tests,
    HAS_PERMS_BY_NAME(N'tyorm_tests', N'SCHEMA', N'INSERT') AS can_insert_tyorm_tests,
    HAS_PERMS_BY_NAME(N'tyorm_tests', N'SCHEMA', N'UPDATE') AS can_update_tyorm_tests,
    HAS_PERMS_BY_NAME(N'tyorm_tests', N'SCHEMA', N'DELETE') AS can_delete_tyorm_tests;

SELECT permission_name
FROM sys.fn_my_permissions(NULL, N'DATABASE')
ORDER BY permission_name;

IF SCHEMA_ID(N'tyorm_tests') IS NOT NULL
BEGIN
    SELECT permission_name
    FROM sys.fn_my_permissions(N'tyorm_tests', N'SCHEMA')
    ORDER BY permission_name;
END;

SELECT
    grantee.name AS database_user,
    permission.class_desc,
    permission.major_id,
    permission.minor_id,
    permission.permission_name,
    permission.state_desc,
    grantor.name AS grantor
FROM sys.database_permissions AS permission
JOIN sys.database_principals AS grantee
    ON grantee.principal_id = permission.grantee_principal_id
LEFT JOIN sys.database_principals AS grantor
    ON grantor.principal_id = permission.grantor_principal_id
WHERE permission.grantee_principal_id = DATABASE_PRINCIPAL_ID(USER_NAME())
ORDER BY permission.class_desc, permission.major_id, permission.permission_name;

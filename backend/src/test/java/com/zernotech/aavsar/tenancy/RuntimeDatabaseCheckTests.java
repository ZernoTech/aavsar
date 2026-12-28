package com.zernotech.aavsar.tenancy;

import java.sql.DriverManager;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "AAVSAR_TEST_FIXTURES", matches = "true")
class RuntimeDatabaseCheckTests {
    @ParameterizedTest
    @CsvSource({
        "website_codes, GRANT SELECT(digest) ON website_codes TO aavsar_runtime",
        "website_send_limits, GRANT DELETE ON website_send_limits TO aavsar_runtime",
        "owner_resets, GRANT UPDATE(attempts) ON owner_resets TO aavsar_runtime",
        "owner_login_codes, GRANT SELECT ON owner_login_codes TO aavsar_runtime",
        "staff_access, GRANT SELECT(encoded) ON staff_access TO aavsar_runtime",
        "tenants, ALTER TABLE tenants NO FORCE ROW LEVEL SECURITY",
        "app_users, ALTER TABLE app_users NO FORCE ROW LEVEL SECURITY",
        "venues, ALTER TABLE venues NO FORCE ROW LEVEL SECURITY",
        "owner_login_codes, ALTER TABLE owner_login_codes RENAME TO missing_login_codes"
    })
    void rejectsUnsafeConfiguration(String table, String change) throws Exception {
        // Use one transaction on the disposable fixture cluster. No other connection
        // sees the permission change and rollback restores the original schema.
        try (var connection = DriverManager.getConnection(System.getenv("DB_URL"),
                System.getenv("PGUSER"), System.getenv("PGPASSWORD"))) {
            connection.setAutoCommit(false);
            try {
                var db = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
                db.execute(change);
                db.execute("SET LOCAL SESSION AUTHORIZATION aavsar_runtime");
                var check = new RuntimeDatabaseCheck(db);
                var error = assertThrows(IllegalStateException.class, check::afterPropertiesSet);
                assertTrue(error.getMessage().contains(table), error::getMessage);
            } finally {
                connection.rollback();
            }
        }
    }
}

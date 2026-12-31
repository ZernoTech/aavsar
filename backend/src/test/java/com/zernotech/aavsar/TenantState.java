package com.zernotech.aavsar;

import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;

/** Read-only fixture observer. Compare whole rows without printing sensitive row contents. */
record TenantState(UUID business, Map<String, String> digests) {
    static TenantState capture(JdbcTemplate admin, UUID business) {
        // One statement gives one consistent snapshot. Identifiers come from the
        // disposable cluster's catalog, with SQL identifier and literal quoting.
        String query = admin.queryForObject("""
            select string_agg(format(
                'select %L as relation, encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t))::text,
                 ''[]''), ''UTF8'')), ''hex'') as digest from public.%I t where %I = %L::uuid',
                table_name, table_name, column_name, ?::text), ' union all ')
            from information_schema.columns
            where table_schema='public' and (column_name='tenant_id' or (table_name='tenants' and column_name='id'))
            """, String.class, business);
        var digests = new TreeMap<String, String>();
        admin.query(query, (org.springframework.jdbc.core.RowCallbackHandler)
                row -> digests.put(row.getString("relation"), row.getString("digest")));
        assertTrue(digests.keySet().containsAll(java.util.Set.of("tenants","customers","bookings","payments","venue_staff")));
        return new TenantState(business, digests);
    }

    void assertUnchanged(JdbcTemplate admin) {
        var after = capture(admin, business).digests();
        assertEquals(digests.keySet(), after.keySet());
        digests.forEach((table, before) -> assertTrue(before.equals(after.get(table)), "Unexpected change in " + table));
    }
}

package com.zernotech.aavsar.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("runtime")
class AccountService implements UserDetailsService {
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;

    AccountService(JdbcTemplate db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
    }

    record Activation(@NotNull UUID code, @OwnerPassword String password) {}
    record StaffActivation(@NotNull UUID code, @NotBlank @Size(min=15, max=128) String password) {}

    void activate(Activation request) {
        UUID id = db.queryForObject("select public.activate_owner(?, ?)", UUID.class,
                request.code().toString(), passwords.encode(request.password()));
        if (id == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    String activateStaff(StaffActivation request) {
        String handle = db.queryForObject("select public.activate_staff(?,?)", String.class,
            request.code().toString(), passwords.encode(request.password()));
        if (handle == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return handle;
    }

    @Override
    public UserDetails loadUserByUsername(String email) {
        if (email.length() > 254) throw new UsernameNotFoundException("Unknown owner");
        if (email.strip().matches("(?i)s-[0-9a-f]{12}"))
            return db.query("select * from public.staff_login(?)", (row,i) ->
                User.withUsername(row.getString("staff_id")+":"+row.getString("tenant_id")+":"+row.getString("generation"))
                    .password(row.getString("encoded")).roles("STAFF").build(), email.strip())
                .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Unknown staff"));
        return db.query("select *, public.owner_version(account_id,business_id) as version from public.owner_login(?)", (row, i) ->
                User.withUsername(row.getObject("account_id", UUID.class) + ":" +
                        row.getObject("business_id", UUID.class))
                    .password(row.getString("encoded")).authorities("ROLE_OWNER","VERSION_"+row.getString("version")).build(), email)
                .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Unknown owner"));
    }

    boolean currentVersion(Authentication owner) {
        String[] ids = owner.getName().split(":");
        UUID version = db.queryForObject("select public.owner_version(?,?)", UUID.class,
            UUID.fromString(ids[0]), UUID.fromString(ids[1]));
        return version != null && owner.getAuthorities().stream()
            .anyMatch(a -> ("VERSION_" + version).equals(a.getAuthority()));
    }
}

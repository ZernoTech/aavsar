package com.zernotech.aavsar.auth;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
@Profile("runtime")
class OwnerController {
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;

    OwnerController(JdbcTemplate db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
    }

    record Registration(@NotBlank @Email @Size(max=254) String email,
                        @NotBlank @Size(max=150) String business) {}
    record Activation(@NotNull UUID code, @NotBlank @Size(min=15, max=128) String password) {}

    @GetMapping("/csrf")
    Map<String,String> csrf(CsrfToken token) {
        return Map.of("token", token.getToken());
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void register(@Valid @RequestBody Registration request) {
        db.queryForObject("select public.request_owner(?, ?)", Object.class,
                request.email().strip(), request.business().strip());
    }

    @PostMapping("/activate")
    @ResponseStatus(HttpStatus.CREATED)
    void activate(@Valid @RequestBody Activation request) {
        UUID id = db.queryForObject("select public.activate_owner(?, ?)", UUID.class,
                request.code().toString(), passwords.encode(request.password()));
        if (id == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    @PostMapping("/activate-staff")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String,String> activateStaff(@Valid @RequestBody Activation request) {
        String handle=db.queryForObject("select public.activate_staff(?,?)",String.class,
                request.code().toString(),passwords.encode(request.password()));
        if (handle==null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return Map.of("login",handle);
    }

    @GetMapping("/me")
    @Transactional(readOnly=true)
    Map<String,Object> me(Principal principal) {
        String[] identity = principal.getName().split(":");
        if (identity.length==3) {
            var profile=db.queryForList("select * from public.employee_home(?,?,?)",
                    UUID.fromString(identity[0]),UUID.fromString(identity[1]),UUID.fromString(identity[2]))
                    .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
            profile.put("tasks",new tools.jackson.databind.json.JsonMapper().readTree((String)profile.get("tasks")));
            return profile;
        }
        db.queryForMap("select set_config('aavsar.user_id', ?, true), set_config('aavsar.tenant_id', ?, true)",
                identity[0], identity[1]);
        return db.queryForList("""
            select t.id, t.name, u.email, m.role_code, t.trial_started_at, t.trial_ends_at,
                   now() < t.trial_ends_at as trial_active
            from tenants t join tenant_memberships m on m.tenant_id = t.id
            join app_users u on u.id = m.user_id
            where m.role_code = 'OWNER' and t.id = aavsar_tenant_id() and u.id = aavsar_user_id()
            """).stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
    }
}

package com.zernotech.aavsar.auth;

import java.security.Principal;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
@Profile("runtime")
class EmployeeService {
    private final JdbcTemplate db;
    private final JsonMapper mapper;

    EmployeeService(JdbcTemplate db, JsonMapper mapper) {
        this.db = db;
        this.mapper = mapper;
    }

    private record Identity(UUID staff, UUID business, UUID generation) {
        static Identity from(Principal principal) {
            String[] ids = principal.getName().split(":", -1);
            if (ids.length != 3) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            return new Identity(UUID.fromString(ids[0]), UUID.fromString(ids[1]), UUID.fromString(ids[2]));
        }
    }

    boolean recordLogin(Principal principal) {
        Identity id = Identity.from(principal);
        return Boolean.TRUE.equals(db.queryForObject("select public.record_staff_login(?,?,?)",
            Boolean.class, id.staff(), id.business(), id.generation()));
    }

    @Transactional(readOnly = true)
    public JsonNode workspace(Principal principal) {
        Identity id = Identity.from(principal);
        String profile = db.queryForObject("select public.employee_workspace(?,?,?)", String.class,
            id.staff(), id.business(), id.generation());
        if (profile == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return mapper.readTree(profile);
    }

    void advance(Principal principal, UUID booking, String stage) {
        Identity id = Identity.from(principal);
        if (!Boolean.TRUE.equals(db.queryForObject("select public.employee_advance(?,?,?,?,?)",
                Boolean.class, id.staff(), id.business(), id.generation(), booking, stage))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    void finish(Principal principal, UUID task) {
        Identity id = Identity.from(principal);
        if (!Boolean.TRUE.equals(db.queryForObject("select public.employee_finish(?,?,?,?)",
                Boolean.class, id.staff(), id.business(), id.generation(), task))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }
}

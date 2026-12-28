package com.zernotech.aavsar.auth;

import java.sql.SQLException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class PlanLimitErrors {
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<Void> capacity(DataIntegrityViolationException ex) {
        if (ex.getMostSpecificCause() instanceof SQLException sql && "23P29".equals(sql.getSQLState())) {
            return ResponseEntity.status(422).build();
        }
        throw ex;
    }
}

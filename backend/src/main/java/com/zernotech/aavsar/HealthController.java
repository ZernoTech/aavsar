
package com.zernotech.aavsar;

import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.LivenessState;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class HealthController {
    private final ApplicationAvailability availability;

    HealthController(ApplicationAvailability availability) {
        this.availability = availability;
    }

    // Preserve the existing website probe contract, including the application identifier.
    @GetMapping("/api/health")
    public ResponseEntity<Map<String, String>> health() {
        boolean alive = availability.getLivenessState() == LivenessState.CORRECT;
        return ResponseEntity.status(alive ? 200 : 503).body(Map.of(
                "application", "Aavsar", "status", alive ? "UP" : "DOWN"));
    }
}

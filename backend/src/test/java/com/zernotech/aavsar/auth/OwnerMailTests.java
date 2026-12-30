package com.zernotech.aavsar.auth;

import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class OwnerMailTests {
    @Test void expiryOnlyTouchesOldGeneratedFiles(@TempDir Path dir) throws Exception {
        var now = Instant.now();
        var old = Files.createFile(dir.resolve("aavsar-preview-"+UUID.randomUUID()+".txt"));
        var fresh = Files.createFile(dir.resolve("aavsar-preview-"+UUID.randomUUID()+".txt"));
        var legacy = Files.createFile(dir.resolve(UUID.randomUUID()+".txt"));
        var unrelated = Files.createFile(dir.resolve("aavsar-preview-notes.txt"));
        for (var f : new Path[]{old, legacy, unrelated}) Files.setLastModifiedTime(f,FileTime.from(now.minusSeconds(86401)));
        OwnerMail.expirePreviews(dir, now);
        assertFalse(Files.exists(old));
        assertTrue(Files.exists(fresh) && Files.exists(legacy) && Files.exists(unrelated));
    }
}

package com.zernotech.aavsar;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.env.MockEnvironment;
import static org.junit.jupiter.api.Assertions.*;

class HostedInstanceLockTests {
    @Test void onePerRoleReleasesOnStop(@TempDir Path dir) throws Exception {
        var runtime = new MockEnvironment().withProperty("AAVSAR_STATE_DIR",dir.toString());
        runtime.setActiveProfiles("runtime");
        var platform = new MockEnvironment().withProperty("AAVSAR_STATE_DIR",dir.toString());
        platform.setActiveProfiles("platform");
        var first = new HostedInstanceLock(runtime);
        try {
            assertThrows(IllegalStateException.class, () -> new HostedInstanceLock(runtime));
            new HostedInstanceLock(platform).release();
        } finally {
            first.release();
        }
        new HostedInstanceLock(runtime).release();
        runtime.withProperty("AAVSAR_STATE_DIR","relative");
        assertThrows(IllegalStateException.class, () -> new HostedInstanceLock(runtime));
    }
}

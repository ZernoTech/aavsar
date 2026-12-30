package com.zernotech.aavsar;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/** One process per hosted role. The supervisor supplies the same private local directory on every restart. */
@Component
@Lazy(false)
@Profile({"runtime", "platform"})
final class HostedInstanceLock {
    private final FileLock lease;

    HostedInstanceLock(Environment env) throws IOException {
        if (DeploymentGuard.local(env)) {
            lease = null;
            return;
        }
        Path directory = Path.of(env.getRequiredProperty("AAVSAR_STATE_DIR"));
        if (!directory.isAbsolute() || !Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS)) {
            throw new IllegalStateException("Configure an absolute private service state directory");
        }
        String role = env.getActiveProfiles()[0];
        var channel = FileChannel.open(directory.resolve("aavsar-" + role + ".lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
        try {
            lease = channel.tryLock();
            if (lease == null) throw new IllegalStateException("Another Aavsar " + role + " process is active");
        } catch (OverlappingFileLockException duplicate) {
            channel.close();
            throw new IllegalStateException("Duplicate Aavsar " + role + " process", duplicate);
        } catch (IOException | RuntimeException failure) {
            channel.close();
            throw failure;
        }
    }

    @PreDestroy
    void release() throws IOException {
        // Never delete a lock file. Another process may already be waiting on that inode.
        if (lease != null) lease.channel().close();
    }
}

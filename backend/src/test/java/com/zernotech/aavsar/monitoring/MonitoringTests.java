package com.zernotech.aavsar.monitoring;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import jakarta.servlet.ServletException;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.health.contributor.Status;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

@ExtendWith(OutputCaptureExtension.class)
class MonitoringTests {
    @Test
    void probeFailsClosedAndRecoversWithoutPerRequestQueries(CapturedOutput output) throws Exception {
        var db = mock(DataSource.class);
        var connection = mock(Connection.class);
        when(db.getConnection()).thenReturn(connection)
            .thenThrow(new SQLException("private-db-string")).thenReturn(connection);
        when(connection.isValid(2)).thenReturn(true, false, true);
        var beans = new StaticListableBeanFactory();
        beans.addBean("db", db);
        var probe = new DatabaseProbe(beans.getBeanProvider(DataSource.class));
        assertEquals(Status.DOWN, probe.health().getStatus());
        probe.sample();
        for (int i=0; i<100; i++) assertEquals(Status.UP, probe.health().getStatus());
        verify(db).getConnection();
        assertFalse(probe.readyAt(System.nanoTime() + TimeUnit.SECONDS.toNanos(16)));
        probe.sample();
        assertEquals(Status.DOWN, probe.health().getStatus());
        probe.sample();
        assertEquals(Status.DOWN, probe.health().getStatus());
        probe.sample();
        assertEquals(Status.UP, probe.health().getStatus());
        verify(connection, times(3)).close();
        assertFalse(output.getAll().contains("private-db-string"));
    }

    @Test
    void serverErrorsAreLoggedWithoutRequestData(CapturedOutput output) throws Exception {
        var request = new MockHttpServletRequest("GET", "/api/auth/private-path");
        request.setQueryString("secret=private-value");
        var filter = new ApiRequestLog();
        filter.doFilter(request, new MockHttpServletResponse(),
            (req, res) -> ((MockHttpServletResponse) res).setStatus(502));
        assertThrows(ServletException.class, () -> filter.doFilter(request, new MockHttpServletResponse(),
            (req, res) -> { throw new ServletException("private-error"); }));
        assertTrue(output.getAll().contains("area=authentication status=502 duration_ms="));
        assertTrue(output.getAll().contains("area=authentication status=500 duration_ms="));
        assertFalse(output.getAll().contains("private-"));
    }
}

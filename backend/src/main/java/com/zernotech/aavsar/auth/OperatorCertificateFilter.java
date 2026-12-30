package com.zernotech.aavsar.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Hosted platform only. The HTTPS connector validates the client chain and
 * proves key possession. Bind every request, including session reuse, to the
 * individually provisioned leaf. Never accept a certificate from a header.
 */
final class OperatorCertificateFilter extends OncePerRequestFilter {
    private final byte[] expected;

    OperatorCertificateFilter(String fingerprint) {
        expected = HexFormat.of().parseHex(fingerprint);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!matches(request)) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            return;
        }
        chain.doFilter(request, response);
    }

    private boolean matches(HttpServletRequest request) {
        if (!request.isSecure() || !(request.getAttribute("jakarta.servlet.request.X509Certificate")
                instanceof X509Certificate[] certificates) || certificates.length == 0) return false;
        try {
            X509Certificate leaf = certificates[0];
            leaf.checkValidity();
            return MessageDigest.isEqual(expected, MessageDigest.getInstance("SHA-256").digest(leaf.getEncoded()));
        } catch (CertificateException | NoSuchAlgorithmException unavailable) {
            return false;
        }
    }
}

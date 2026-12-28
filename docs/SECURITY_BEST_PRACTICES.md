# Security Best Practices - Stitchcode QR Studio

## Overview

This document outlines the security architecture and best practices implemented in Stitchcode QR Studio as of August 2026.

## Core Security Principles

### 1. Offline-First Architecture
- **Zero external requests**: The app never sends data to any server
- **Bundled dependencies**: All libraries (fonts, decoder) are included in the build
- **Local processing**: QR encoding, logo stitching, and decode testing happen entirely in-browser

### 2. Data Protection
- **Encryption at rest (v2 Vault):** Saved builds are stored in an encrypted **IndexedDB** vault (`stitchcode-vault`) using **AES-256-GCM** with a random 256-bit Data Encryption Key (DEK) held only as a non-extractable `CryptoKey` in memory (raw key bytes are zeroed immediately after import).
- **Two honest tiers:**
  1. **Device-only tier (default):** Wraps the DEK with a random per-profile device key in `localStorage` (honestly documented as local device obfuscation, not passphrase secrecy).
  2. **Optional Passphrase tier:** Derives a Key Encryption Key via **PBKDF2-SHA256 with 600,000 iterations** (OWASP 2026 standard) and a fresh 16-byte random salt, rotating the DEK and re-encrypting all vault records atomically.
- **Encrypted backup option:** Passphrase-protected users can export backups encrypted with PBKDF2-SHA256 (600k) + AES-256-GCM, and all imported JSON backups pass strict schema + SVG sanitization checks.

### 3. Content Security
- **Strict CSP:** No `'unsafe-inline'` in `script-src` (`script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; object-src 'none'`), paired with build-time SHA-384 Subresource Integrity (`SRI`) on emitted assets.
- **No `eval()`:** Zero usage of dynamic code execution.
- **SVG safety:** Uploaded SVGs are sanitized through DOMPurify's SVG profile with external `http(s)://` references and `@import` rules stripped.

### 4. Input Validation
- **Protocol allowlisting:** Only `http`/`https` URLs allowed in Link mode; `javascript:`, `vbscript:`, and HTML/SVG `data:` URIs are blocked across Link, Batch CSV, Web Share Target, and WebMCP.
- **Payload size & spreadsheet safety:** ISO/IEC 18004 capacity validation, linear-time CSV parsing (ReDoS-safe), formula-neutralized CSV exports (`csvCell`), and IDN punycode (`xn--`) warnings.
- **Email header injection prevention:** Newline characters stripped and RFC 6068 percent-encoded.

## Cryptographic Implementation

### Encryption Flow
```
User Builds → JSON.stringify → AES-256-GCM (random 256-bit DEK, 12-byte IV) → IndexedDB
                                          ↑
                    Device Wrap Key OR PBKDF2-SHA256 (600,000 iters + 16-byte salt)
```

### Security Parameters
| Parameter | Value | Standard |
|-----------|-------|----------|
| Encryption Algorithm | AES-256-GCM | NIST SP 800-38D |
| Key Size | 256 bits | FIPS 197 |
| Key Derivation (Passphrase) | PBKDF2-SHA256 | NIST SP 800-132 |
| Iterations | 600,000 | OWASP 2026 |
| Salt Length | 16 bytes | NIST recommendation |
| IV Length | 12 bytes | GCM optimal size |

## Threat Model

### Assets Protected
- WiFi passwords
- Contact information (vCards)
- Phone numbers
- Email addresses
- Custom messages
- User-uploaded logos

### Threat Actors
- Malicious websites (XSS attempts)
- Physical device access
- Network attackers (MITM)
- Compromised dependencies

### Mitigations
| Threat | Mitigation |
|--------|------------|
| XSS | Strict CSP, no eval(), output encoding |
| Data theft | Encryption, secure contexts |
| MITM | HTTPS requirement, no external requests |
| Supply chain | Bundled deps, integrity checks |

## Production Deployment Requirements

### Mandatory
1. **HTTPS Only**: Serve over TLS 1.3 with HSTS
2. **Security Headers**:
   ```
   Content-Security-Policy: default-src 'self'; script-src 'self' blob:; ...
   X-Frame-Options: DENY
   X-Content-Type-Options: nosniff
   Permissions-Policy: camera=(), microphone=(), geolocation=()
   ```
3. **Secure Cookies**: If using any cookies (not required for this app)

### Recommended
1. Subresource Integrity for any future CDN resources
2. Regular dependency audits (`npm audit`)
3. Automated security scanning in CI/CD
4. Bug bounty program for responsible disclosure

## Electron-Specific Security

When running as desktop app:
- `nodeIntegration: false` (default)
- `contextIsolation: true` (default)
- CSP enforced via session headers
- Preload script minimal API exposure

## Compliance

This implementation aligns with:
- OWASP Top 10 (2026)
- OWASP ASVS Level 1
- GDPR Article 25 (Data Protection by Design)
- NIST Cybersecurity Framework

## Reporting Security Issues

See [SECURITY.md](../SECURITY.md) for responsible disclosure process.

---

*Last updated: August 17, 2026*
*Next review: August 2027*

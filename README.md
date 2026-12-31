# fileDroprr

> Share Anything. Anywhere. Securely.

Cross-platform, browser-based file sharing built with **React + TypeScript**, **Java 17 + Spring Boot**, **WebRTC + WebSocket** (with automatic HTTP long-poll fallback), and **PostgreSQL / H2** (metadata only — zero file bytes stored on disk).

---

## Project Structure

```text
xenderNEO/
├── client/                     # React 18 + TypeScript + Vite + Tailwind CSS
│   ├── public/                 # App icons, logo, PWA manifest
│   ├── src/
│   │   ├── components/         # Reusable UI (ConfirmModal, NetworkDiagnostics, QrCode, Logo, ErrorBoundary)
│   │   ├── screens/            # Transfer flow screens (Send, Receive, Transfer, Complete)
│   │   ├── views/              # Main pages (Home, Devices, History, My Files, NEO Shield, Settings, About Us, Connect PC)
│   │   ├── transfer/           # Transfer engine (chunks, OPFS stream writer, SHA-256 Worker, resumability, rooms, stats)
│   │   ├── utils/              # API, signaling (WS + HTTP fallback), crypto, IndexedDB storage, Turbo, WebRTC
│   │   └── types/              # Shared TypeScript protocol definitions
│   ├── tests/                  # Node unit tests (transfer engine, resumability, ICE diagnostics, rooms)
│   ├── Dockerfile
│   └── nginx.conf
│
├── server/                     # Java 17 + Spring Boot 3.4 signaling & metadata server
│   ├── src/main/java/com/xenderneo/
│   │   ├── config/             # AppProperties, OriginPolicy, SecurityHeadersFilter, WebSocketConfig
│   │   ├── controller/         # REST API, HTTP signaling fallback, Turbo RAM stream bridge
│   │   ├── domain/             # JPA entities (metadata only)
│   │   ├── repository/         # Spring Data JPA repositories
│   │   ├── service/            # Session, Presence, RoomManagement, IceConfig, TurboStream, Metadata, RateLimiter, Sanitizer
│   │   └── ws/                 # Unified WebSocket/HTTP signaling handler
│   ├── src/main/resources/
│   │   ├── db/migration/       # Flyway SQL migrations (V1, V2, V3)
│   │   ├── application*.yml    # Default (H2), postgres, and prod profiles
│   │   └── logback-spring.xml  # Console (dev) & structured JSON (prod) logging
│   ├── src/test/               # JUnit unit & WebSocket integration tests
│   └── Dockerfile
│
├── deploy/                     # Production deployment configs
│   ├── caddy/Caddyfile         # Automatic HTTPS/WSS reverse proxy
│   └── coturn/                 # TURN relay configuration example
│
├── docs/                       # Documentation
│   ├── DEPLOYMENT.md           # Production hosting, TLS, TURN, backups & test checklist
│   └── demo/                   # Architecture notes & demo docs
│
├── scripts/
│   └── backup-postgres.sh      # Compressed PostgreSQL metadata backup script
│
├── .env.example                # Environment variable template (no real secrets)
├── docker-compose.yml          # Local PostgreSQL + optional TURN profile
├── docker-compose.prod.yml     # Full production stack
└── package.json                # Workspace helper scripts
```

---

## Quick Start (Local Development)

> **Prerequisites:** **Java 17** (`JAVA_HOME` pointing to JDK 17) and **Node.js 20+**.  
> On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.  
> When running with PostgreSQL (`npm run dev:server:postgres`), set `POSTGRES_PASSWORD` in your environment first (no default password is shipped in `application-postgres.yml`).

Open two PowerShell terminals in `xenderNEO/`:

```powershell
# Terminal 1 — Backend (Java 17 + Spring Boot on :8080)
$env:JAVA_HOME = "C:\path\to\jdk-17"   # only needed if default java is not 17
npm.cmd run dev:server

# Terminal 2 — Frontend (React + TypeScript + Vite on :5173)
npm.cmd run dev:client
```

- **This PC:** `http://localhost:5173/`
- **Other devices (same Wi-Fi):** `http://<YOUR-LAN-IP>:5173/` *(always use port `5173`, not `8080`)*

---

## Tests & Production Build

```powershell
npm test --prefix client   # Frontend unit tests
npm run build              # TypeScript check + Vite production bundle
npm run test:server        # Spring Boot unit & integration tests
```

For HTTPS/WSS, PostgreSQL, and `coturn` production hosting, see [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).

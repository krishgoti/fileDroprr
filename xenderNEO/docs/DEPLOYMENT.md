# fileDroprr — Production Deployment Guide

This guide covers deploying **fileDroprr** publicly with **HTTPS/WSS**, **PostgreSQL + Flyway**, **coturn TURN relay**, **Docker Compose**, health checks, backups, and cross-network testing.

---

## 1. Prerequisites

- Linux VPS / cloud VM with a **public IPv4 address** and a domain pointing to it (e.g. `share.example.com`).
- Docker Engine + Docker Compose v2.
- Open firewall ports:
  - `80/tcp`, `443/tcp` — Caddy HTTPS & WSS (automatic Let's Encrypt TLS).
  - `3478/udp`, `3478/tcp` — `coturn` STUN/TURN listener.
  - `49152-49252/udp` — `coturn` relay media/data port range.
  - **Do NOT expose** PostgreSQL `5432` or Spring Boot `8080` publicly.

---

## 2. Configure Secrets

```bash
cp .env.example .env
# Generate strong random secrets:
openssl rand -hex 32   # use for POSTGRES_PASSWORD
openssl rand -hex 32   # use for TURN_SHARED_SECRET
openssl rand -hex 32   # use for XENDERNEO_ADMIN_API_KEY
```

Never commit `.env`, TLS private keys, or database dumps.

---

## 3. Launch Production Stack

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Verify health:

```bash
curl -fsS https://share.example.com/api/health
curl -fsS https://share.example.com/api/ice-servers
# Verify contact submissions fail closed without admin key (must return 403):
curl -i https://share.example.com/api/contact
# With admin key:
curl -H "X-Admin-Key: $XENDERNEO_ADMIN_API_KEY" https://share.example.com/api/contact
```

---

## 4. Database Backups & Restore

Run [backup-postgres.sh](../scripts/backup-postgres.sh) manually or via cron (`0 3 * * *`):

```bash
chmod +x scripts/backup-postgres.sh
./scripts/backup-postgres.sh
```

Restore example:

```bash
gunzip -c backups/xenderneo-YYYYMMDDTHHMMSSZ.sql.gz | \
  docker exec -i xenderneo-postgres-prod psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
```

---

## 5. Cross-Network Verification Checklist

Do **not** claim universal connectivity until every scenario below has been tested on real devices after deployment:

- [ ] Same Wi-Fi (Windows Chrome ↔ iPhone Safari, Windows ↔ Android Chrome)
- [ ] Different Wi-Fi networks
- [ ] Wi-Fi ↔ 4G/5G mobile data
- [ ] Mobile data ↔ mobile data (confirm `TURN Relay` route in **Devices → Network Diagnostics**)
- [ ] Restrictive corporate/campus NAT
- [ ] Network switch during active WebRTC transfer (verify ICE restart + missing-chunk recovery)
- [ ] Large file test (`100 MB`, `500 MB`, `1 GB`, `2 GB`) recording throughput, completion time, RAM, and full SHA-256 verification
- [ ] Multi-device room (`1 sender → 2+ receivers` simultaneously)

---

## 6. Monitoring & Logs

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f server caddy coturn
```

The `prod` Spring profile emits structured JSON logs without file contents or secrets.

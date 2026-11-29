# KJ CONNECT

A real-time, mobile-first communication, video calling, and curated music PWA built with React, TypeScript, Express, WebSockets, WebRTC, and Cloud SQL PostgreSQL.

## Features

- **Authentication & KJ Admin Control**: Email/password registration and sign-in (`scrypt` salted password hashing + HMAC-SHA256 session tokens), Google Sign-In via Firebase Auth, and a dedicated **KJ Admin** account (`kjmtunzi@gmail.com`) with exclusive permission to upload, edit, or delete KJ Music tracks.
- **Real-Time Private & Group Messaging**: WebSocket-powered 1-to-1 and group chats supporting text, photos, videos, microphone voice notes, typing indicators, live online presence, and read receipts.
- **Persistent Cloud Database & Media Storage**: All users, messages, groups, music metadata, call logs, and binary media chunks (`media_objects` / `media_chunks` with HTTP `206 Partial Content` range streaming) are persisted in PostgreSQL.
- **1-to-1 WebRTC Video Calling**: Real-time offer/answer/ICE signaling over WebSockets, incoming call accept/reject UI, microphone mute, camera toggle, and front/rear camera switching.
- **KJ Music Shared Library**: Continuous background audio playback across all tabs, play/pause/seek/repeat controls, and Service Worker caching for offline listening.
- **Installable Offline-Ready PWA**: `vite-plugin-pwa` app shell caching, IndexedDB conversation/music caching, and automatic offline message outbox synchronization upon reconnection.

## Environment Configuration

See `.env.example` for optional runtime variables:

- `KJ_ADMIN_EMAIL`: Email address granted KJ Admin privileges (defaults to `kjmtunzi@gmail.com`).
- `KJ_ADMIN_PASSCODE`: Optional server-side passcode override for KJ Admin sign-in. If unset, the owner can claim the KJ Admin account once from the **KJ Admin** tab on the sign-in screen.
- `SESSION_SECRET`: Optional HMAC signing secret (falls back to a random per-process secret if unset).
- `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`: WebRTC TURN relay configuration (see below).

Database connection variables (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`) are injected by Cloud SQL in AI Studio.

## WebRTC & TURN Server Requirements

KJ CONNECT uses public Google STUN servers (`stun:stun.l.google.com:19302`) by default, which works for direct peer-to-peer calls on most home/office networks. However, **a TURN relay server is required in production** for reliable video calls when either participant is behind:
- Carrier-grade NAT (mobile LTE/5G networks)
- Symmetric NATs or restrictive corporate/university firewalls that block direct UDP hole-punching

To enable TURN relaying:
1. Provision a TURN server (e.g., self-hosted **coturn** or a managed provider like Metered/Cloudflare Calls).
2. Set `TURN_URL` (e.g. `turns:turn.example.com:5349`), `TURN_USERNAME`, and `TURN_CREDENTIAL` in your environment secrets.
3. The backend endpoint `/api/calls/ice-config` automatically includes your TURN credentials for authenticated callers without exposing them to unauthenticated users.

## Local Development & Production Deployment

```bash
# Install dependencies
npm install

# Run full-stack Express + WebSocket + Vite dev server on port 3000
npm run dev

# Type-check and build production frontend bundle
npm run lint
npm run build

# Start production server on port 3000
npm start
```

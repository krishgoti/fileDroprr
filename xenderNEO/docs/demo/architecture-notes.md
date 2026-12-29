# XenderNEO Architecture Summary

- **Frontend:** React + Vite + Tailwind CSS + Lucide React
- **Signaling:** Node.js + Express + Socket.IO (metadata relay only)
- **Transport:** WebRTC DataChannel with 4-byte indexed chunking
- **Verification:** SHA-256 computed before send and after receive
- **Local Library:** IndexedDB categorization, search, duplicates, preview

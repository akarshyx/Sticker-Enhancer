---
name: OpenAPI codegen compatibility
description: Constraints for this workspace's generated Zod/client packages
---

Keep generated API contracts browser-neutral and compatible with the workspace's Zod 3 setup: prefer plain numeric schemas over OpenAPI integer formats, and represent uploaded bytes as base64 JSON instead of browser-only File/Blob schemas.

**Why:** The shared codegen pipeline emits `z.int()` for integer formats and DOM-only types for binary request bodies, which breaks the composite library typecheck.

**How to apply:** Before adding an OpenAPI endpoint, check generated output assumptions; rerun codegen and `pnpm run typecheck:libs` immediately after contract edits.
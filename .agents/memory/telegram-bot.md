---
name: Telegram bot setup
description: Durable decisions for the Telegram QR rewards bot.
---

The bot uses the direct Telegram Bot API with long polling rather than a Replit connector or webhook.

**Why:** Telegram connector setup was unavailable, while long polling works with only the securely stored bot token and avoids requiring a public webhook.

**How to apply:** Keep bot credentials in Replit Secrets/environment settings, and preserve the single INR-pa​​ise wallet model when adding future payout methods so the same earnings cannot be withdrawn twice.

The user-facing Telegram navigation is intentionally single-message: after language selection, menu buttons edit the existing message, and every sub-screen uses a Back button instead of sending another menu.

**Why:** Repeated menu messages made the chat cluttered and the user explicitly requested one menu only.

**How to apply:** New user flows should edit the current Telegram message whenever possible; only send a new message when Telegram cannot edit the previous one, and include Back rather than a full menu.
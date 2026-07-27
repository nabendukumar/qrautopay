---
name: Telegram bot setup
description: Durable decisions for the Telegram QR rewards bot.
---

The bot uses the direct Telegram Bot API with long polling rather than a Replit connector or webhook.

**Why:** Telegram connector setup was unavailable, while long polling works with only the securely stored bot token and avoids requiring a public webhook.

**How to apply:** Keep bot credentials in Replit Secrets/environment settings, and preserve the single INR-pa​​ise wallet model when adding future payout methods so the same earnings cannot be withdrawn twice.
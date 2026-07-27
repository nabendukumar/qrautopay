import { and, eq } from "drizzle-orm";
import { db, botUsers, qrRequests, withdrawals } from "@workspace/db";
import { logger } from "./logger";

type TelegramUser = {
  id: number;
  first_name?: string;
  username?: string;
};

type TelegramChat = { id: number };

type TelegramMessage = {
  message_id: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
  reply_to_message?: { message_id: number };
};

type TelegramCallback = {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
};

type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallback;
};

type ReplyMarkup = {
  inline_keyboard: Array<Array<{ text: string; callback_data: string; url?: string }>>;
};

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID;
const FIVE_MINUTES = 5 * 60 * 1000;
const BASE_PRICE_PAISE = 2_000;
const TIER_PRICE_PAISE = 1_000;
const MIN_WITHDRAWAL_PAISE = 20_000;

let botUsername = "your_bot";
const activeQrTimers = new Map<
  number,
  { interval: ReturnType<typeof setInterval>; timeout: ReturnType<typeof setTimeout> }
>();

const labels = {
  en: {
    greeting:
      "Welcome! QR generation is available here.\n\nPrice per QR: ₹20 / $0.20\n\nChoose your language:",
    menu: "Choose an option:",
    qr: "Generate QR",
    withdraw: "Withdraw",
    balance: "Balance",
    refer: "Refer",
    generating: (seconds: number) =>
      `⏳ Generating QR, please wait...\n\n${timerBar(seconds)}  ${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`,
    waiting: "The 5-minute generation window is complete. Please wait for the admin to send your QR link.",
    adminNotified: "Your request has been sent to the admin. The QR link will be delivered here after review.",
    balanceText: (inr: string, usd: string, price: string, refs: number) =>
      `Your balance\n\nINR: ₹${inr}\nUSDT: $${usd}\nCurrent QR rate: ₹${price} / $${(Number(price) / 100).toFixed(2)}\nReferrals: ${refs}`,
    chooseMethod: "Choose your withdrawal method:",
    askUsdt: "Send your Binance ID for USDT withdrawal.",
    askInr: "Send your UPI ID for INR withdrawal.",
    confirm: (method: string, account: string, amount: string) =>
      `Withdrawal request\n\nMethod: ${method}\nAccount: ${account}\nAmount: ₹${amount}\n\nPress Submit to send it to admin.`,
    low: "Low balance. Minimum withdrawal is ₹200 / $2.",
    submitted: "✅ Withdrawal request submitted.\n\nPlease wait for 2 hours for payout.",
    approved: "Approved. Your withdrawal has been approved by the admin.",
    declined: "Your withdrawal was declined. The amount has been returned to your balance.",
    referral: (link: string, refs: number) =>
      `Your referral link:\n${link}\n\nSuccessful referrals: ${refs}\nEvery 10 referrals increases your QR rate by ₹10 / $0.10.`,
    linkSent: "The admin has sent your QR link. Check the message above.",
    generic: "Please use the buttons below to continue.",
  },
  zh: {
    greeting: "欢迎！这里可以生成二维码。\n\n每个二维码价格：₹20 / $0.20\n\n请选择语言：",
    menu: "请选择操作：",
    qr: "生成二维码",
    withdraw: "提现",
    balance: "余额",
    refer: "邀请",
    generating: (seconds: number) =>
      `⏳ 正在生成二维码，请稍候...\n\n${timerBar(seconds)}  ${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`,
    waiting: "5分钟生成时间已结束，请等待管理员发送二维码链接。",
    adminNotified: "您的请求已发送给管理员，审核后链接会发送到这里。",
    balanceText: (inr: string, usd: string, price: string, refs: number) =>
      `您的余额\n\nINR：₹${inr}\nUSDT：$${usd}\n当前二维码价格：₹${price} / $${(Number(price) / 100).toFixed(2)}\n邀请人数：${refs}`,
    chooseMethod: "请选择提现方式：",
    askUsdt: "请发送您的 Binance ID 以提现 USDT。",
    askInr: "请发送您的 UPI ID 以提现 INR。",
    confirm: (method: string, account: string, amount: string) =>
      `提现申请\n\n方式：${method}\n账户：${account}\n金额：₹${amount}\n\n点击 Submit 提交给管理员。`,
    low: "余额不足。最低提现金额为 ₹200 / $2。",
    submitted: "✅ 提现申请已提交。\n\n请等待2小时到账。",
    approved: "提现已批准。",
    declined: "提现被拒绝，金额已退回您的余额。",
    referral: (link: string, refs: number) =>
      `您的邀请链接：\n${link}\n\n成功邀请：${refs} 人\n每邀请10人，二维码价格增加 ₹10 / $0.10。`,
    linkSent: "管理员已发送二维码链接，请查看上方消息。",
    generic: "请使用下面的按钮继续。",
  },
} as const;

function languageFor(user: { language: string }): "en" | "zh" {
  return user.language === "zh" ? "zh" : "en";
}

function timerBar(seconds: number): string {
  const filled = Math.max(0, Math.min(10, Math.ceil(seconds / 30)));
  return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}`;
}

function menuMarkup(): ReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: "Generate QR", callback_data: "menu:qr" },
        { text: "Withdraw", callback_data: "menu:withdraw" },
      ],
      [
        { text: "Balance", callback_data: "menu:balance" },
        { text: "Refer", callback_data: "menu:refer" },
      ],
    ],
  };
}

function backMarkup(): ReplyMarkup {
  return {
    inline_keyboard: [[{ text: "‹ Back to menu", callback_data: "menu:home" }]],
  };
}

function languageMarkup(): ReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: "English", callback_data: "language:en" },
        { text: "中文", callback_data: "language:zh" },
      ],
    ],
  };
}

function methodMarkup(): ReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: "USDT", callback_data: "withdraw_method:usdt" },
        { text: "INR", callback_data: "withdraw_method:inr" },
      ],
      [{ text: "‹ Back to menu", callback_data: "menu:home" }],
    ],
  };
}

function adminMarkup(kind: "qr" | "withdraw", id: number): ReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: "Approve", callback_data: `admin:approve:${kind}:${id}` },
        { text: "Decline", callback_data: `admin:decline:${kind}:${id}` },
      ],
    ],
  };
}

async function telegram<T = TelegramMessage>(
  method: string,
  body: Record<string, unknown>,
): Promise<T> {
  if (!TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), method === "getUpdates" ? 35_000 : 15_000);
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  const result = (await response.json()) as {
    ok: boolean;
    result?: T;
    description?: string;
  };
  if (!response.ok || !result.ok) {
    throw new Error(result.description ?? `Telegram ${method} failed`);
  }
  return result.result as T;
}

async function sendMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: ReplyMarkup,
): Promise<TelegramMessage> {
  return telegram<TelegramMessage>("sendMessage", {
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function ensureUser(from: TelegramUser, refId?: string) {
  const telegramId = String(from.id);
  const existing = await db
    .select()
    .from(botUsers)
    .where(eq(botUsers.telegramId, telegramId))
    .limit(1);
  if (existing[0]) {
    await db
      .update(botUsers)
      .set({ username: from.username ?? existing[0].username, firstName: from.first_name ?? existing[0].firstName })
      .where(eq(botUsers.telegramId, telegramId));
    return existing[0];
  }

  let referredBy: string | undefined;
  if (refId && refId !== telegramId) {
    const referrer = await db
      .select()
      .from(botUsers)
      .where(eq(botUsers.telegramId, refId))
      .limit(1);
    if (referrer[0]) {
      referredBy = refId;
      await db
        .update(botUsers)
        .set({ referralCount: referrer[0].referralCount + 1 })
        .where(eq(botUsers.telegramId, refId));
    }
  }

  const inserted = await db
    .insert(botUsers)
    .values({
      telegramId,
      username: from.username,
      firstName: from.first_name ?? "Telegram user",
      referredBy,
    })
    .returning();
  return inserted[0];
}

async function getUser(telegramId: string) {
  const result = await db
    .select()
    .from(botUsers)
    .where(eq(botUsers.telegramId, telegramId))
    .limit(1);
  return result[0];
}

function priceFor(referrals: number): number {
  return BASE_PRICE_PAISE + Math.floor(referrals / 10) * TIER_PRICE_PAISE;
}

function inr(paise: number): string {
  return (paise / 100).toFixed(2);
}

function usd(paise: number): string {
  return (paise / 10_000).toFixed(2);
}

function formatUser(from: TelegramUser): string {
  return `${from.first_name ?? "Unknown"}${from.username ? ` (@${from.username})` : ""} [${from.id}]`;
}

async function showMenu(chatId: number, user: NonNullable<Awaited<ReturnType<typeof getUser>>>) {
  const language = languageFor(user);
  await sendMessage(chatId, labels[language].menu, menuMarkup());
}

async function editMenuMessage(
  message: TelegramMessage,
  text: string,
  replyMarkup: ReplyMarkup,
): Promise<TelegramMessage> {
  return telegram<TelegramMessage>("editMessageText", {
    chat_id: message.chat.id,
    message_id: message.message_id,
    text,
    reply_markup: replyMarkup,
  });
}

async function handleStart(message: TelegramMessage, from: TelegramUser, text: string) {
  const refId = text.split(/\s+/)[1]?.replace(/^ref_/, "");
  const user = await ensureUser(from, refId);
  await db.update(botUsers).set({ pendingAction: null, pendingMethod: null, pendingAccount: null, pendingMessageId: null }).where(eq(botUsers.telegramId, user.telegramId));
  await sendMessage(message.chat.id, labels.en.greeting, languageMarkup());
}

async function handleQr(message: TelegramMessage, user: NonNullable<Awaited<ReturnType<typeof getUser>>>, from: TelegramUser) {
  const chatId = message.chat.id;
  const previousTimer = activeQrTimers.get(chatId);
  if (previousTimer) {
    clearInterval(previousTimer.interval);
    clearTimeout(previousTimer.timeout);
    activeQrTimers.delete(chatId);
  }
  const price = priceFor(user.referralCount);
  const expiresAt = new Date(Date.now() + FIVE_MINUTES);
  const inserted = await db
    .insert(qrRequests)
    .values({
      telegramId: user.telegramId,
      pricePaise: price,
      expiresAt,
    })
    .returning();
  const request = inserted[0];
  const language = languageFor(user);
  await telegram("sendChatAction", { chat_id: chatId, action: "typing" });
  await editMenuMessage(message, labels[language].generating(300), backMarkup());
  const timerMessage = message;

  if (ADMIN_CHAT_ID) {
    const adminMessage = await sendMessage(
      ADMIN_CHAT_ID,
      `New QR request #${request.id}\nUser: ${formatUser(from)}\nPrice: ₹${inr(price)} / $${usd(price)}\n\nReply to this message with the QR link. Then use Approve or Decline.`,
      adminMarkup("qr", request.id),
    );
    await db.update(qrRequests).set({ adminMessageId: adminMessage.message_id }).where(eq(qrRequests.id, request.id));
  }

  let remaining = 300;
  const interval = setInterval(() => {
    remaining -= 10;
    if (remaining <= 0) {
      clearInterval(interval);
      return;
    }
    void telegram("editMessageText", {
      chat_id: chatId,
      message_id: timerMessage.message_id,
      text: labels[language].generating(remaining),
      reply_markup: backMarkup(),
    }).catch((error) => logger.warn({ error }, "Unable to update QR timer"));
  }, 10_000);

  const timeout = setTimeout(() => {
    clearInterval(interval);
    activeQrTimers.delete(chatId);
    void telegram("editMessageText", {
      chat_id: chatId,
      message_id: timerMessage.message_id,
      text: `${labels[language].waiting}\n\n${labels[language].adminNotified}`,
      reply_markup: backMarkup(),
    }).catch((error) => logger.warn({ error }, "Unable to finish QR timer"));
  }, FIVE_MINUTES);
  activeQrTimers.set(chatId, { interval, timeout });
}

async function handleBalance(chatId: number, user: NonNullable<Awaited<ReturnType<typeof getUser>>>) {
  const language = languageFor(user);
  const price = priceFor(user.referralCount);
  await sendMessage(chatId, labels[language].balanceText(inr(user.balancePaise), usd(user.balancePaise), inr(price), user.referralCount), backMarkup());
}

async function handleRefer(chatId: number, user: NonNullable<Awaited<ReturnType<typeof getUser>>>) {
  const language = languageFor(user);
  await sendMessage(chatId, labels[language].referral(`https://t.me/${botUsername}?start=ref_${user.telegramId}`, user.referralCount), backMarkup());
}

async function handleUserCallback(query: TelegramCallback) {
  const message = query.message;
  if (!message) return;
  const user = await getUser(String(query.from.id));
  if (!user) return;
  const data = query.data ?? "";
  const language = languageFor(user);
  await telegram("answerCallbackQuery", { callback_query_id: query.id });

  if (data.startsWith("language:")) {
    const selected = data.endsWith(":zh") ? "zh" : "en";
    await db.update(botUsers).set({ language: selected }).where(eq(botUsers.telegramId, user.telegramId));
    const fresh = await getUser(user.telegramId);
    if (fresh) await editMenuMessage(message, labels[selected].menu, menuMarkup());
    return;
  }
  if (data === "menu:home") {
    const activeTimer = activeQrTimers.get(message.chat.id);
    if (activeTimer) {
      clearInterval(activeTimer.interval);
      clearTimeout(activeTimer.timeout);
      activeQrTimers.delete(message.chat.id);
    }
    await db.update(botUsers).set({ pendingAction: null, pendingMethod: null, pendingAccount: null, pendingMessageId: null }).where(eq(botUsers.telegramId, user.telegramId));
    await telegram("editMessageText", {
      chat_id: message.chat.id,
      message_id: message.message_id,
      text: labels[language].menu,
      reply_markup: menuMarkup(),
    });
    return;
  }
  if (data === "menu:qr") {
    await handleQr(message, user, query.from);
    return;
  }
  if (data === "menu:balance") {
    const price = priceFor(user.referralCount);
    await editMenuMessage(
      message,
      labels[language].balanceText(
        inr(user.balancePaise),
        usd(user.balancePaise),
        inr(price),
        user.referralCount,
      ),
      backMarkup(),
    );
    return;
  }
  if (data === "menu:refer") {
    await editMenuMessage(
      message,
      labels[language].referral(
        `https://t.me/${botUsername}?start=ref_${user.telegramId}`,
        user.referralCount,
      ),
      backMarkup(),
    );
    return;
  }
  if (data === "menu:withdraw") {
    await editMenuMessage(message, labels[language].chooseMethod, methodMarkup());
    return;
  }
  if (data.startsWith("withdraw_method:")) {
    const method = data.endsWith(":usdt") ? "USDT" : "INR";
    await db.update(botUsers).set({ pendingAction: "withdraw_account", pendingMethod: method }).where(eq(botUsers.telegramId, user.telegramId));
    const promptMessage = await editMenuMessage(
      message,
      method === "USDT" ? labels[language].askUsdt : labels[language].askInr,
      backMarkup(),
    );
    await db.update(botUsers).set({ pendingMessageId: promptMessage.message_id }).where(eq(botUsers.telegramId, user.telegramId));
    return;
  }
  if (data === "withdraw_submit") {
    if (user.balancePaise < MIN_WITHDRAWAL_PAISE || !user.pendingAccount || !user.pendingMethod) {
      await editMenuMessage(message, labels[language].low, methodMarkup());
      return;
    }
    const withdrawal = (await db.insert(withdrawals).values({
      telegramId: user.telegramId,
      method: user.pendingMethod,
      account: user.pendingAccount,
      amountPaise: user.balancePaise,
    }).returning())[0];
    await db.update(botUsers).set({ balancePaise: 0, pendingAction: null, pendingMethod: null, pendingAccount: null, pendingMessageId: null }).where(eq(botUsers.telegramId, user.telegramId));
    if (ADMIN_CHAT_ID) {
      const adminMessage = await sendMessage(ADMIN_CHAT_ID, `New withdrawal #${withdrawal.id}\nUser: ${formatUser(query.from)}\nMethod: ${withdrawal.method}\nAccount: ${withdrawal.account}\nAmount: ₹${inr(withdrawal.amountPaise)} / $${usd(withdrawal.amountPaise)}`, adminMarkup("withdraw", withdrawal.id));
      await db.update(withdrawals).set({ adminMessageId: adminMessage.message_id }).where(eq(withdrawals.id, withdrawal.id));
    }
    await editMenuMessage(message, labels[language].submitted, backMarkup());
  }
}

async function handleAdminCallback(query: TelegramCallback) {
  if (!ADMIN_CHAT_ID || String(query.from.id) !== ADMIN_CHAT_ID || !query.message) return;
  const parts = (query.data ?? "").split(":");
  if (parts.length !== 4) return;
  const [, action, kind, rawId] = parts;
  const id = Number(rawId);
  await telegram("answerCallbackQuery", { callback_query_id: query.id });

  if (kind === "qr") {
    const request = (await db.select().from(qrRequests).where(eq(qrRequests.id, id)).limit(1))[0];
    if (!request || request.status !== "pending") return;
    const targetUser = await getUser(request.telegramId);
    if (!targetUser) return;
    if (action === "approve") {
      await db.update(qrRequests).set({ status: "approved" }).where(and(eq(qrRequests.id, id), eq(qrRequests.status, "pending")));
      await db.update(botUsers).set({ balancePaise: targetUser.balancePaise + request.pricePaise }).where(eq(botUsers.telegramId, request.telegramId));
      const language = languageFor(targetUser);
      await sendMessage(Number(request.telegramId), `${labels[language].approved}\nAdded: ₹${inr(request.pricePaise)} / $${usd(request.pricePaise)}\n\n${labels[language].balanceText(inr(targetUser.balancePaise + request.pricePaise), usd(targetUser.balancePaise + request.pricePaise), inr(priceFor(targetUser.referralCount)), targetUser.referralCount)}`, backMarkup());
      await telegram("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } });
    } else if (action === "decline") {
      await db.update(qrRequests).set({ status: "declined" }).where(and(eq(qrRequests.id, id), eq(qrRequests.status, "pending")));
      await sendMessage(Number(request.telegramId), "Your QR request was declined by the admin.", backMarkup());
      await telegram("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } });
    }
    return;
  }

  if (kind === "withdraw") {
    const withdrawal = (await db.select().from(withdrawals).where(eq(withdrawals.id, id)).limit(1))[0];
    if (!withdrawal || withdrawal.status !== "pending") return;
    const targetUser = await getUser(withdrawal.telegramId);
    if (!targetUser) return;
    if (action === "approve") {
      await db.update(withdrawals).set({ status: "approved" }).where(and(eq(withdrawals.id, id), eq(withdrawals.status, "pending")));
      const language = languageFor(targetUser);
      await sendMessage(Number(withdrawal.telegramId), labels[language].approved, backMarkup());
    } else if (action === "decline") {
      await db.update(withdrawals).set({ status: "declined" }).where(and(eq(withdrawals.id, id), eq(withdrawals.status, "pending")));
      await db.update(botUsers).set({ balancePaise: targetUser.balancePaise + withdrawal.amountPaise }).where(eq(botUsers.telegramId, withdrawal.telegramId));
      const language = languageFor(targetUser);
      await sendMessage(Number(withdrawal.telegramId), labels[language].declined, backMarkup());
    }
    await telegram("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } });
  }
}

async function handleAdminReply(message: TelegramMessage): Promise<boolean> {
  if (!ADMIN_CHAT_ID || String(message.chat.id) !== ADMIN_CHAT_ID || !message.reply_to_message?.message_id || !message.text) return false;
  const repliedTo = message.reply_to_message.message_id;
  const request = (await db.select().from(qrRequests).where(eq(qrRequests.adminMessageId, repliedTo)).limit(1))[0];
  if (!request) return false;
  const url = message.text.trim();
  if (!/^https?:\/\/\S+$/i.test(url)) {
    await sendMessage(ADMIN_CHAT_ID, "Please reply with a valid http(s) QR link.");
    return true;
  }
  await db.update(qrRequests).set({ link: url }).where(eq(qrRequests.id, request.id));
  const user = await getUser(request.telegramId);
  if (user) {
    await sendMessage(Number(request.telegramId), url, backMarkup());
  }
  await sendMessage(ADMIN_CHAT_ID, `QR link forwarded to user for request #${request.id}. Now choose Approve or Decline.`);
  return true;
}

async function handleMessage(message: TelegramMessage) {
  const from = message.from;
  if (!from) return;
  if (ADMIN_CHAT_ID && String(message.chat.id) === ADMIN_CHAT_ID && await handleAdminReply(message)) return;
  if (message.text?.startsWith("/start")) {
    await handleStart(message, from, message.text);
    return;
  }
  const user = await ensureUser(from);
  if (message.text?.startsWith("/menu")) {
    await showMenu(message.chat.id, user);
    return;
  }
  if (user.pendingAction === "withdraw_account" && message.text) {
    const account = message.text.trim();
    if (account.length < 3 || account.length > 120) {
      await sendMessage(message.chat.id, "Please send a valid account ID.", backMarkup());
      return;
    }
    await db.update(botUsers).set({ pendingAccount: account, pendingAction: "withdraw_confirm" }).where(eq(botUsers.telegramId, user.telegramId));
    const language = languageFor(user);
    const promptMessageId = user.pendingMessageId ?? message.message_id;
    if (user.balancePaise < MIN_WITHDRAWAL_PAISE) {
      await telegram("editMessageText", {
        chat_id: message.chat.id,
        message_id: promptMessageId,
        text: labels[language].low,
        reply_markup: methodMarkup(),
      });
    } else {
      await telegram("editMessageText", {
        chat_id: message.chat.id,
        message_id: promptMessageId,
        text: labels[language].confirm(user.pendingMethod ?? "INR", account, inr(user.balancePaise)),
        reply_markup: {
          inline_keyboard: [[{ text: "Submit", callback_data: "withdraw_submit" }], [{ text: "‹ Back to menu", callback_data: "menu:home" }]],
        },
      });
    }
    return;
  }
  await sendMessage(message.chat.id, labels[languageFor(user)].generic, backMarkup());
}

async function poll(offset: number): Promise<number> {
  const updates = await telegram<TelegramUpdate[]>("getUpdates", {
    offset,
    timeout: 25,
    allowed_updates: ["message", "callback_query"],
  });
  let nextOffset = offset;
  for (const update of updates ?? []) {
    nextOffset = update.update_id + 1;
    try {
      if (update.callback_query) {
        if (update.callback_query.data?.startsWith("admin:")) await handleAdminCallback(update.callback_query);
        else await handleUserCallback(update.callback_query);
      } else if (update.message) {
        await handleMessage(update.message);
      }
    } catch (error) {
      logger.error({ error, updateId: update.update_id }, "Telegram update failed");
    }
  }
  return nextOffset;
}

export async function startTelegramBot() {
  if (!TOKEN) {
    logger.warn("TELEGRAM_BOT_TOKEN is not configured; Telegram bot is disabled");
    return;
  }
  try {
    logger.info("Connecting to Telegram Bot API");
    const me = await telegram<TelegramUser>("getMe", {});
    botUsername = me.username ?? botUsername;
    await telegram("deleteWebhook", { drop_pending_updates: false });
    await telegram("setMyCommands", {
      commands: [
        { command: "start", description: "Start the bot" },
        { command: "menu", description: "Open the menu" },
      ],
    });
    logger.info({ botUsername }, "Telegram bot connected");
    let offset = 0;
    while (true) {
      try {
        offset = await poll(offset);
      } catch (error) {
        logger.error({ error }, "Telegram polling failed; retrying");
        await new Promise((resolve) => setTimeout(resolve, 5_000));
      }
    }
  } catch (error) {
    logger.error({ error }, "Telegram bot startup failed");
  }
}
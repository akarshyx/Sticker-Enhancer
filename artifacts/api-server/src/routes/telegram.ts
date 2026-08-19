import { Router, type IRouter } from "express";
import {
  GetTelegramStatusResponse,
  UploadStickerPackBody,
  UploadStickerPackResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
const telegramApiBase = "https://api.telegram.org";

type TelegramResponse<T> = {
  ok: boolean;
  result?: T;
  description?: string;
};

type TelegramUser = {
  first_name: string;
  username?: string;
};

function botToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

async function callTelegram<T>(
  token: string,
  method: string,
  body?: FormData,
): Promise<TelegramResponse<T>> {
  const response = await fetch(`${telegramApiBase}/bot${token}/${method}`, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(30_000),
  });

  const raw = await response.text();
  if (!raw.trim()) {
    return {
      ok: false,
      description: `Telegram returned an empty response (HTTP ${response.status}).`,
    };
  }

  let payload: TelegramResponse<T>;
  try {
    payload = JSON.parse(raw) as TelegramResponse<T>;
  } catch {
    return {
      ok: false,
      description: `Telegram returned an unreadable response (HTTP ${response.status}).`,
    };
  }
  if (!response.ok && payload.ok !== false) {
    return { ok: false, description: `Telegram returned HTTP ${response.status}.` };
  }
  return payload;
}

async function getBot(token: string): Promise<TelegramResponse<TelegramUser>> {
  return callTelegram<TelegramUser>(token, "getMe");
}

function normalizedPackName(shortName: string, username: string): string {
  const suffix = `_by_${username.toLowerCase().replace(/[^a-z0-9_]/g, "")}`;
  const base =
    shortName
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, Math.max(1, 64 - suffix.length)) || "penguin_stickers";
  return `${base}${suffix}`.slice(0, 64);
}

function stickerInput(fieldName: string): string {
  return JSON.stringify({
    sticker: `attach://${fieldName}`,
    format: "animated",
    emoji_list: ["🐧"],
  });
}

function appendStickerFile(
  form: FormData,
  fieldName: string,
  fileName: string,
  contentBase64: string,
  mimeType: string,
): void {
  const buffer = Buffer.from(contentBase64, "base64");
  form.append(fieldName, new Blob([buffer], { type: mimeType }), fileName);
}

router.get("/telegram/status", async (req, res) => {
  const token = botToken();
  if (!token) {
    res.json(
      GetTelegramStatusResponse.parse({
        connected: false,
        canUpload: false,
        botName: null,
        botUsername: null,
        message: "Add TELEGRAM_BOT_TOKEN to connect a bot.",
      }),
    );
    return;
  }

  try {
    const payload = await getBot(token);
    if (!payload.ok || !payload.result) {
      res.json(
        GetTelegramStatusResponse.parse({
          connected: false,
          canUpload: false,
          botName: null,
          botUsername: null,
          message: payload.description || "Telegram did not accept the bot token.",
        }),
      );
      return;
    }

    res.json(
      GetTelegramStatusResponse.parse({
        connected: true,
        canUpload: true,
        botName: payload.result.first_name,
        botUsername: payload.result.username || null,
        message: "Bot is connected and ready to publish animated stickers.",
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Telegram status check failed");
    res.json(
      GetTelegramStatusResponse.parse({
        connected: false,
        canUpload: false,
        botName: null,
        botUsername: null,
        message: "Telegram could not be reached right now.",
      }),
    );
  }
});

router.post("/telegram/upload-pack", async (req, res) => {
  const parsed = UploadStickerPackBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a pack title, owner ID, and at least one processed sticker." });
    return;
  }

  const token = botToken();
  if (!token) {
    res.status(400).json({ error: "Telegram bot token is not configured." });
    return;
  }

  const ownerUserId = parsed.data.ownerUserId;
  if (!Number.isSafeInteger(ownerUserId) || ownerUserId <= 0) {
    res.status(400).json({ error: "Owner user ID must be a positive Telegram numeric ID." });
    return;
  }

  try {
    const bot = await getBot(token);
    if (!bot.ok || !bot.result?.username) {
      res.status(400).json({ error: bot.description || "Telegram bot identity could not be verified." });
      return;
    }

    const stickerSetName = normalizedPackName(parsed.data.shortName, bot.result.username);
    const first = parsed.data.stickers[0];
    const createForm = new FormData();
    createForm.append("user_id", String(ownerUserId));
    createForm.append("name", stickerSetName);
    createForm.append("title", parsed.data.title);
    createForm.append("sticker_format", "animated");
    createForm.append("stickers", `[${stickerInput("file0")}]`);
    appendStickerFile(
      createForm,
      "file0",
      first.filename,
      first.contentBase64,
      first.mimeType,
    );

    const created = await callTelegram<boolean>(token, "createNewStickerSet", createForm);
    if (!created.ok) {
      res.status(400).json({
        error: created.description || "Telegram could not create the sticker set.",
      });
      return;
    }

    let uploadedCount = 1;
    for (const sticker of parsed.data.stickers.slice(1)) {
      const addForm = new FormData();
      addForm.append("user_id", String(ownerUserId));
      addForm.append("name", stickerSetName);
      addForm.append("sticker", stickerInput("file0"));
      appendStickerFile(
        addForm,
        "file0",
        sticker.filename,
        sticker.contentBase64,
        sticker.mimeType,
      );
      const added = await callTelegram<boolean>(token, "addStickerToSet", addForm);
      if (!added.ok) {
        res.status(400).json({
          error: `Pack created with ${uploadedCount} sticker${uploadedCount === 1 ? "" : "s"}, but ${sticker.filename} failed: ${added.description || "Telegram rejected the file."}`,
        });
        return;
      }
      uploadedCount += 1;
    }

    const result = UploadStickerPackResponse.parse({
      stickerSetName,
      stickerSetUrl: `https://t.me/addstickers/${stickerSetName}`,
      uploadedCount,
      created: true,
      message: `Published ${uploadedCount} animated sticker${uploadedCount === 1 ? "" : "s"} to Telegram.`,
    });
    res.json(result);
  } catch (error) {
    req.log.error({ err: error }, "Telegram sticker pack upload failed");
    res.status(400).json({ error: "Telegram upload failed. Check the owner ID and pack details, then try again." });
  }
});

export default router;
import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import {
  GetStickerGuideResponse,
  ProcessStickerBody,
  ProcessStickerResponse,
} from "@workspace/api-zod";
import { processTgs } from "../lib/sticker-transform";

const router: IRouter = Router();

router.get("/stickers/guide", (_req, res) => {
  res.json(
    GetStickerGuideResponse.parse({
      supportedFormats: ["TGS"],
      animationPreserved: true,
      replacementDescription:
        "A centered, upright navy penguin with a clean belly and no hands or flippers.",
      maxSizeKb: 512,
      notes: [
        "Upload the original Telegram animated sticker file, not a screen recording.",
        "The original mascot is replaced inside the animation layer so it does not show through.",
        "The processed file stays in memory until you upload the pack.",
      ],
    }),
  );
});

router.post("/stickers/process", (req, res) => {
  const parsed = ProcessStickerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Missing sticker filename, type, or file data." });
    return;
  }

  const { filename, mimeType, contentBase64 } = parsed.data;
  if (!filename.toLowerCase().endsWith(".tgs")) {
    res.status(400).json({ error: "Only Telegram animated .tgs stickers are supported." });
    return;
  }

  let source: Buffer;
  try {
    source = Buffer.from(contentBase64, "base64");
  } catch {
    res.status(400).json({ error: "The uploaded sticker data is not valid base64." });
    return;
  }

  if (source.length === 0 || source.length > 512 * 1024) {
    res.status(400).json({ error: "Each sticker must be between 1 byte and 512 KB." });
    return;
  }

  try {
    const result = processTgs(source);
    const data = ProcessStickerResponse.parse({
      id: randomUUID(),
      filename: filename.replace(/\.tgs$/i, "-penguin.tgs"),
      format: "tgs",
      mimeType: mimeType || "application/x-tgsticker",
      sizeBytes: result.content.length,
      contentBase64: result.content.toString("base64"),
      replacement: "upright penguin without hands",
      animationPreserved: true,
      sourceLayerRemoved: result.sourceLayerRemoved,
      note: result.note,
    });
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sticker processing failed.";
    req.log.warn({ err: message, filename }, "Sticker processing rejected");
    res.status(400).json({ error: message });
  }
});

export default router;
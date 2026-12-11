import multer from "multer";
import sharp from "sharp";
import { AdminRequestError } from "./admin-utils.js";

export const serviceImageForm = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 1,
    fileSize: 2 * 1024 * 1024,
    fields: 6,
    parts: 8,
    fieldSize: 4096,
  },
}).single("image");

export async function uploadServiceImage(file: Express.Multer.File) {
  let webp: Buffer;

  try {
    const image = sharp(file.buffer, { limitInputPixels: 25_000_000 });
    const { format } = await image.metadata();

    if (format !== "jpeg" && format !== "png" && format !== "webp") {
      throw new Error("Unsupported image");
    }

    webp = await image
      .rotate()
      .resize({
        width: 1400,
        height: 1400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new AdminRequestError(
      400,
      "Choose a valid JPEG, PNG, or WebP photo under 25 megapixels.",
    );
  }

  const apiKey = process.env.IMGBB_API_KEY?.trim();

  if (!apiKey) {
    throw new AdminRequestError(
      503,
      "The server needs an ImgBB API key for image uploads.",
    );
  }

  const url = new URL("https://api.imgbb.com/1/upload");
  url.searchParams.set("key", apiKey);

  const form = new FormData();
  form.set(
    "image",
    new Blob([new Uint8Array(webp)], { type: "image/webp" }),
    "dorpon-service.webp",
  );

  try {
    const response = await fetch(url, {
      method: "POST",
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });

    const data = (await response.json()) as {
      success?: boolean;
      data?: { url?: string };
    };

    if (!response.ok || !data.success || !data.data?.url) {
      throw new Error("ImgBB rejected the image");
    }

    const hostedImage = new URL(data.data.url);

    if (hostedImage.protocol !== "https:" || hostedImage.hostname !== "i.ibb.co") {
      throw new Error("Unexpected image host");
    }

    return hostedImage.href;
  } catch {
    throw new AdminRequestError(
      502,
      "Image upload failed. Check your ImgBB key or try again.",
    );
  }
}

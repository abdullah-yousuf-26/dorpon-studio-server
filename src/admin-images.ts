import multer from "multer";
import sharp from "sharp";
import { AdminRequestError } from "./admin-utils.js";

export const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

export const serviceImageForm = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 1,
    fileSize: MAX_IMAGE_SIZE,
    fields: 6,
    parts: 8,
    fieldSize: 4096,
  },
}).single("image");

export async function uploadServiceImage(
  file: Pick<Express.Multer.File, "buffer">
) {
  if (
    !file.buffer.length ||
    file.buffer.length > MAX_IMAGE_SIZE
  ) {
    throw new AdminRequestError(
      400,
      "Choose a photo no larger than 2 MB."
    );
  }

  let webp: Buffer;

  try {
    const image = sharp(file.buffer, {
      limitInputPixels: 25_000_000,
    });

    const { format } = await image.metadata();

    if (
      format !== "jpeg" &&
      format !== "png" &&
      format !== "webp"
    ) {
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
      "Choose a valid JPEG, PNG, or WebP photo under 25 megapixels."
    );
  }

  const apiKey = process.env.IMGBB_API_KEY?.trim();

  if (!apiKey) {
    throw new AdminRequestError(
      503,
      "Image upload is not configured on the server."
    );
  }

  const url = new URL(
    "https://api.imgbb.com/1/upload"
  );

  url.searchParams.set("key", apiKey);

  const form = new FormData();

  form.set(
    "image",
    new Blob([new Uint8Array(webp)], {
      type: "image/webp",
    }),
    "dorpon-image.webp"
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

    if (
      !response.ok ||
      !data.success ||
      !data.data?.url
    ) {
      throw new Error("ImgBB rejected the image");
    }

    const hostedImage = new URL(data.data.url);

    if (
      hostedImage.protocol !== "https:" ||
      hostedImage.hostname !== "i.ibb.co"
    ) {
      throw new Error("Unexpected image host");
    }

    return hostedImage.href;
  } catch {
    throw new AdminRequestError(
      502,
      "Image upload failed. Please try again."
    );
  }
}

/* Process a photo submitted during registration */

export async function uploadRegistrationImage(
  value: string
) {
  const prefix =
    /^data:image\/(?:jpeg|png|webp);base64,/;

  if (
    !prefix.test(value) ||
    value.length > Math.ceil(MAX_IMAGE_SIZE / 3) * 4 + 64
  ) {
    throw new AdminRequestError(
      400,
      "Choose a JPEG, PNG, or WebP photo under 2 MB."
    );
  }

  const encoded = value.slice(
    value.indexOf(",") + 1
  );

  if (
    !encoded ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  ) {
    throw new AdminRequestError(
      400,
      "The selected photo is invalid."
    );
  }

  const buffer = Buffer.from(encoded, "base64");

  return uploadServiceImage({ buffer });
}

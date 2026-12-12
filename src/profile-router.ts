import express from "express";
import type { ObjectId } from "mongodb";
import { AdminRequestError, adminObjectId } from "./admin-utils.js";
import { database } from "./database.js";

type ProfileDocument = {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  phone?: string;
};

const profiles = database.collection<ProfileDocument>("users");

export const profileRouter = express.Router();

function profileView(profile: ProfileDocument) {
  return {
    name: profile.name,
    email: profile.email,
    image: profile.image ?? "",
    phone: profile.phone ?? "",
  };
}

function imageUrl(value: unknown) {
  if (value === "" || value === undefined) return null;

  try {
    if (typeof value !== "string" || value.length > 500) {
      throw new Error("Invalid image");
    }

    const url = new URL(value.trim());

    if (url.protocol !== "https:" || url.username || url.password) {
      throw new Error("Invalid image");
    }

    return url.href;
  } catch {
    throw new AdminRequestError(400, "Enter an HTTPS image URL or leave it blank.");
  }
}

profileRouter.get("/", async (_request, response) => {
  const profile = await profiles.findOne({
    _id: adminObjectId(response.locals.user.id),
  });

  if (!profile) throw new AdminRequestError(404, "Profile not found.");

  response.json({ profile: profileView(profile) });
});

profileRouter.patch("/", async (request, response) => {
  const fields = request.body ?? {};
  const name = typeof fields.name === "string" ? fields.name.trim() : "";
  const phone = typeof fields.phone === "string" ? fields.phone.trim() : "";

  if (!name || name.length > 100) {
    throw new AdminRequestError(400, "Enter your name using 1 to 100 characters.");
  }

  if (phone && !/^\+?[0-9 ()-]{6,24}$/.test(phone)) {
    throw new AdminRequestError(400, "Enter a valid phone number or leave it blank.");
  }

  const profile = await profiles.findOneAndUpdate(
    { _id: adminObjectId(response.locals.user.id) },
    { $set: { name, phone, image: imageUrl(fields.image), updatedAt: new Date() } },
    { returnDocument: "after" },
  );

  if (!profile) throw new AdminRequestError(404, "Profile not found.");

  response.json({ profile: profileView(profile) });
});

import express from "express";
import type { ObjectId } from "mongodb";

import {
  AdminRequestError,
  adminObjectId,
} from "./admin-utils.js";

import { database } from "./database.js";

import {
  serviceImageForm,
  uploadServiceImage,
} from "./admin-images.js";

type ProfileDocument = {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  phone?: string;
  updatedAt?: Date;
};

const profiles =
  database.collection<ProfileDocument>("users");

export const profileRouter = express.Router();

function profileView(profile: ProfileDocument) {
  return {
    name: profile.name,
    email: profile.email,
    image: profile.image ?? "",
    phone: profile.phone ?? "",
  };
}

/* Compatibility with older clients */

function imageUrl(value: unknown) {
  if (value === "" || value === undefined) {
    return null;
  }

  try {
    if (
      typeof value !== "string" ||
      value.length > 500
    ) {
      throw new Error("Invalid image");
    }

    const url = new URL(value.trim());

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password
    ) {
      throw new Error("Invalid image");
    }

    return url.href;
  } catch {
    throw new AdminRequestError(
      400,
      "Invalid profile photo."
    );
  }
}

/* GET PROFILE */

profileRouter.get("/", async (_request, response) => {
  const profile = await profiles.findOne({
    _id: adminObjectId(response.locals.user.id),
  });

  if (!profile) {
    throw new AdminRequestError(
      404,
      "Profile not found."
    );
  }

  response.json({
    profile: profileView(profile),
  });
});

/* UPDATE PROFILE */

profileRouter.patch(
  "/",
  serviceImageForm,

  async (request, response) => {
    const fields = request.body ?? {};

    const name =
      typeof fields.name === "string"
        ? fields.name.trim()
        : "";

    const phone =
      typeof fields.phone === "string"
        ? fields.phone.trim()
        : "";

    const imageAction = fields.imageAction;

    if (!name || name.length > 100) {
      throw new AdminRequestError(
        400,
        "Enter your name using 1 to 100 characters."
      );
    }

    if (
      phone &&
      !/^\+?[0-9 ()-]{6,24}$/.test(phone)
    ) {
      throw new AdminRequestError(
        400,
        "Enter a valid phone number or leave it blank."
      );
    }

    const updates: {
      name: string;
      phone: string;
      updatedAt: Date;
      image?: string | null;
    } = {
      name,
      phone,
      updatedAt: new Date(),
    };

    /* Replace photo */

    if (imageAction === "replace") {
      if (!request.file) {
        throw new AdminRequestError(
          400,
          "Please select a profile photo."
        );
      }

      updates.image = await uploadServiceImage(
        request.file
      );
    }

    /* Remove photo from profile */

    else if (imageAction === "remove") {
      if (request.file) {
        throw new AdminRequestError(
          400,
          "Invalid image operation."
        );
      }

      updates.image = null;
    }

    /* Preserve existing photo */

    else if (imageAction === "keep") {
      if (request.file) {
        throw new AdminRequestError(
          400,
          "Invalid image operation."
        );
      }
    }

    /* Existing JSON API compatibility */

    else if (imageAction === undefined) {
      if (request.file) {
        updates.image = await uploadServiceImage(
          request.file
        );
      } else if ("image" in fields) {
        updates.image = imageUrl(fields.image);
      }
    } else {
      throw new AdminRequestError(
        400,
        "Invalid image operation."
      );
    }

    const profile = await profiles.findOneAndUpdate(
      {
        _id: adminObjectId(
          response.locals.user.id
        ),
      },
      {
        $set: updates,
      },
      {
        returnDocument: "after",
      }
    );

    if (!profile) {
      throw new AdminRequestError(
        404,
        "Profile not found."
      );
    }

    response.json({
      profile: profileView(profile),
    });
  }
);

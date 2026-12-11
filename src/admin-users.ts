import express from "express";
import type { ObjectId } from "mongodb";
import {
  AdminRequestError,
  adminObjectId,
  adminPage,
  adminPageSize,
} from "./admin-utils.js";
import { database } from "./database.js";

type CustomerDocument = {
  _id: ObjectId;
  name: string;
  email: string;
  role: "customer" | "admin";
  isBlocked: boolean;
  emailVerified?: boolean;
  createdAt?: Date;
};

const users = database.collection<CustomerDocument>("users");

export const adminUsers = express.Router();

function customerView(user: CustomerDocument) {
  return {
    id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    isBlocked: user.isBlocked === true,
    emailVerified: user.emailVerified === true,
    createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : null,
  };
}

function customerFilter(id: unknown) {
  return { _id: adminObjectId(id), role: "customer" as const };
}

adminUsers.get("/", async (request, response) => {
  const filter = { role: "customer" as const };
  const total = await users.countDocuments(filter);
  const paging = adminPage(request.query.page, total);

  const rows = await users
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((paging.page - 1) * adminPageSize)
    .limit(adminPageSize)
    .toArray();

  response.json({ items: rows.map(customerView), ...paging });
});

adminUsers.get("/:id", async (request, response) => {
  const user = await users.findOne(customerFilter(request.params.id));
  if (!user) throw new AdminRequestError(404, "Customer not found.");

  response.json({ user: customerView(user) });
});

adminUsers.patch("/:id/block", async (request, response) => {
  const isBlocked = request.body?.isBlocked;

  if (typeof isBlocked !== "boolean") {
    throw new AdminRequestError(400, "Choose Block or Unblock.");
  }

  const result = await users.updateOne(
    customerFilter(request.params.id),
    { $set: { isBlocked } },
  );

  if (!result.matchedCount) throw new AdminRequestError(404, "Customer not found.");

  response.json({ isBlocked });
});

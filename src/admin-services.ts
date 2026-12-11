import express from "express";
import { ObjectId, type WithId } from "mongodb";
import { serviceImageForm, uploadServiceImage } from "./admin-images.js";
import {
  AdminRequestError,
  adminObjectId,
  adminPage,
  adminPageSize,
} from "./admin-utils.js";
import { services, type ServiceDocument } from "./services.js";

export const adminServices = express.Router();

function visibleService(id: unknown) {
  return { _id: adminObjectId(id), deletedAt: { $exists: false } };
}

function serviceView(service: WithId<ServiceDocument>) {
  return {
    id: service._id.toHexString(),
    serviceName: service.serviceName,
    category: service.category,
    description: service.description,
    price: service.price,
    duration: service.duration,
    image: service.image,
    status: service.status,
  };
}

function requiredText(value: unknown, label: string, maxLength: number) {
  const text = typeof value === "string" ? value.trim() : "";

  if (!text || text.length > maxLength) {
    throw new AdminRequestError(
      400,
      `${label} is required and can be up to ${maxLength} characters.`,
    );
  }

  return text;
}

function statusValue(value: unknown): ServiceDocument["status"] {
  if (value === "active" || value === "inactive") return value;

  throw new AdminRequestError(400, "Select Active or Inactive.");
}

function serviceInput(body: Record<string, unknown>) {
  const serviceName = requiredText(body.serviceName, "Service name", 100);
  const category = requiredText(body.category, "Category", 80);
  const description = requiredText(body.description, "Description", 2000);
  const priceText = requiredText(body.price, "Price", 18);
  const durationText = requiredText(body.duration, "Duration", 10);
  const price = Number(priceText);
  const duration = Number(durationText);

  if (
    !/^\d+(\.\d{1,2})?$/.test(priceText) ||
    price <= 0 ||
    !Number.isSafeInteger(Math.round(price * 100))
  ) {
    throw new AdminRequestError(400, "Enter a positive price with up to two decimal places.");
  }

  if (!/^\d+$/.test(durationText) || !Number.isSafeInteger(duration) || duration <= 0) {
    throw new AdminRequestError(400, "Enter the duration as a positive whole number of minutes.");
  }

  return {
    serviceName,
    category,
    description,
    price,
    duration,
    status: statusValue(body.status),
  };
}

adminServices.get("/", async (request, response) => {
  const filter = { deletedAt: { $exists: false } };
  const total = await services.countDocuments(filter);
  const paging = adminPage(request.query.page, total);

  const rows = await services
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((paging.page - 1) * adminPageSize)
    .limit(adminPageSize)
    .toArray();

  response.json({ items: rows.map(serviceView), ...paging });
});

adminServices.get("/:id", async (request, response) => {
  const service = await services.findOne(visibleService(request.params.id));
  if (!service) throw new AdminRequestError(404, "Service not found.");

  response.json({ service: serviceView(service) });
});

adminServices.post("/", serviceImageForm, async (request, response) => {
  const fields = serviceInput({ status: "active", ...request.body });
  if (!request.file) throw new AdminRequestError(400, "Choose a service photo.");

  const image = await uploadServiceImage(request.file);
  const service = { ...fields, image, _id: new ObjectId(), createdAt: new Date() };

  await services.insertOne(service);

  response.status(201).json({ service: serviceView(service) });
});

adminServices.put("/:id", serviceImageForm, async (request, response) => {
  const fields = serviceInput(request.body ?? {});
  const filter = visibleService(request.params.id);
  const original = await services.findOne(filter);

  if (!original) throw new AdminRequestError(404, "Service not found.");

  const updates = request.file
    ? { ...fields, image: await uploadServiceImage(request.file) }
    : fields;

  const saved = await services.findOneAndUpdate(
    filter,
    { $set: updates },
    { returnDocument: "after" },
  );

  if (!saved) throw new AdminRequestError(404, "Service not found.");

  response.json({ service: serviceView(saved) });
});

adminServices.patch("/:id/status", async (request, response) => {
  const status = statusValue(request.body?.status);
  const result = await services.updateOne(
    visibleService(request.params.id),
    { $set: { status } },
  );

  if (!result.matchedCount) throw new AdminRequestError(404, "Service not found.");

  response.json({ status });
});

adminServices.delete("/:id", async (request, response) => {
  const result = await services.updateOne(
    visibleService(request.params.id),
    { $set: { deletedAt: new Date(), status: "inactive" } },
  );

  if (!result.matchedCount) throw new AdminRequestError(404, "Service not found.");

  response.status(204).end();
});

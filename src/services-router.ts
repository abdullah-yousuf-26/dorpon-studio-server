import express from "express";
import { ObjectId, type Filter, type Sort } from "mongodb";
import { requireAuth } from "./auth-guard.js";
import { mongoClient } from "./database.js";
import { services, type ServiceDocument } from "./services.js";

export const servicesRouter = express.Router();

const sorts: Record<string, Sort> = {
  newest: { createdAt: -1, _id: -1 },
  "price-asc": { price: 1, _id: 1 },
  "price-desc": { price: -1, _id: -1 },
};

function clean(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function positiveInteger(value: unknown, fallback: number, max: number) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return fallback;

  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0
    ? Math.min(number, max)
    : fallback;
}

function publicService(service: ServiceDocument) {
  return {
    id: service._id.toHexString(),
    serviceName: service.serviceName,
    category: service.category,
    description: service.description,
    price: service.price,
    duration: service.duration,
    image: service.image,
  };
}

servicesRouter.get("/", async (request, response) => {
  const query = clean(request.query.q, 80);
  const category = clean(request.query.category, 80);
  const sort = clean(request.query.sort, 20);
  const limit = positiveInteger(request.query.limit, 12, 24);
  const requestedPage = positiveInteger(request.query.page, 1, 10_000);
  const filter: Filter<ServiceDocument> = { status: "active" };

  if (query) {
    const literal = query.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&");
    filter.serviceName = { $regex: literal, $options: "i" };
  }

  if (category) filter.category = category;

  await mongoClient.connect();

  const [total, categories] = await Promise.all([
    services.countDocuments(filter),
    services.distinct("category", { status: "active" }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const order = Object.hasOwn(sorts, sort) ? sorts[sort] : sorts.newest;

  const result = await services
    .find(filter)
    .sort(order)
    .skip((page - 1) * limit)
    .limit(limit)
    .toArray();

  response.json({
    services: result.map(publicService),
    categories: categories.sort((first, second) => first.localeCompare(second)),
    total,
    page,
    totalPages,
  });
});

servicesRouter.get("/:id", requireAuth, async (request, response) => {
  const { id } = request.params;

  if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) {
    response.status(404).json({ error: "Service not found." });
    return;
  }

  const service = await services.findOne({
    _id: new ObjectId(id),
    status: "active",
  });

  if (!service) {
    response.status(404).json({ error: "Service not found." });
    return;
  }

  response.json({ service: publicService(service) });
});

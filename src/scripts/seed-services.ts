import { ObjectId } from "mongodb";
import { mongoClient } from "../database.js";
import { services, type ServiceDocument } from "../services.js";

type SampleService = Omit<ServiceDocument, "_id" | "status" | "createdAt">;

const samples: SampleService[] = [
  {
    serviceName: "Signature Cut & Finish",
    category: "Haircut & Styling",
    description: "A consultation, precision cut, and polished finish shaped around your hair and everyday routine.",
    price: 1200,
    duration: 45,
    image: "/catalog/haircut.jpg",
  },
  {
    serviceName: "Dimensional Hair Color",
    category: "Hair Coloring",
    description: "A tailored color service for a softer grow-out, blended tones, and a finish with depth and shine.",
    price: 3400,
    duration: 120,
    image: "/catalog/color.jpg",
  },
  {
    serviceName: "Botanical Repair Treatment",
    category: "Hair Treatment",
    description: "A nourishing wash and conditioning treatment for dry or overworked hair, followed by a gentle finish.",
    price: 1600,
    duration: 50,
    image: "/catalog/treatment.jpg",
  },
  {
    serviceName: "Hydration Facial",
    category: "Facial & Skincare",
    description: "A gentle cleanse, facial massage, and hydrating mask chosen for your skin’s needs.",
    price: 2100,
    duration: 60,
    image: "/catalog/facial.jpg",
  },
  {
    serviceName: "Soft Glam Makeup",
    category: "Makeup",
    description: "Fresh skin, defined eyes, and a balanced finish for celebrations, photos, and special evenings.",
    price: 2800,
    duration: 75,
    image: "/catalog/makeup.jpg",
  },
  {
    serviceName: "Classic Manicure & Pedicure",
    category: "Manicure & Pedicure",
    description: "Nail shaping, cuticle care, a gentle massage, and classic polish for hands and feet.",
    price: 1500,
    duration: 60,
    image: "/catalog/nails.jpg",
  },
  {
    serviceName: "Relaxing Back Massage",
    category: "Spa & Massage",
    description: "A focused back, neck, and shoulder massage with pressure adjusted to your comfort.",
    price: 1900,
    duration: 45,
    image: "/catalog/massage.jpg",
  },
];

try {
  await mongoClient.connect();

  await services.createIndexes([
    { key: { status: 1, createdAt: -1, _id: -1 }, name: "catalog_recent" },
    { key: { status: 1, price: 1, _id: 1 }, name: "catalog_price" },
    { key: { status: 1, category: 1, price: 1, _id: 1 }, name: "catalog_category_price" },
  ]);

  const now = Date.now();

  const result = await services.bulkWrite(
    samples.map((sample, index) => ({
      updateOne: {
        filter: { _id: new ObjectId((index + 1).toString(16).padStart(24, "d")) },
        update: {
          $setOnInsert: {
            ...sample,
            status: "active",
            createdAt: new Date(now - index * 1000),
          },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  );

  console.log("Seed complete. Added:", result.upsertedCount, "| Already present:", result.matchedCount);
} catch (error) {
  console.error("Could not seed the service catalog.", error instanceof Error ? error.name : "");
  process.exitCode = 1;
} finally {
  await mongoClient.close();
}

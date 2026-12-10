import express from "express";
import { database, mongoClient } from "./database.js";

const app = express();
const service = "dorpon-studio-api";
const port = Number(process.env.PORT ?? 5000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a whole number from 1 to 65535.");
}

app.disable("x-powered-by");

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok", service });
});

app.get("/api/ready", async (_request, response) => {
  response.set("Cache-Control", "no-store");

  try {
    await mongoClient.connect();
    await database.command({ ping: 1 });
    response.json({ status: "ready", service, database: "connected" });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.warn(`MongoDB readiness check failed (${errorName}).`);
    response.status(503).json({
      status: "unavailable",
      service,
      database: "unreachable",
    });
  }
});

app.use((_request, response) => {
  response.status(404).json({ error: "Route not found." });
});

const server = app.listen(port, (error) => {
  if (error) {
    console.error("Could not start the Dorpon Studio API:", error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`Dorpon Studio API listening on port ${port}.`);
});

function shutdown() {
  process.off("SIGINT", shutdown);
  process.off("SIGTERM", shutdown);

  server.close(() => {
    void mongoClient.close().catch(() => {
      console.error("Could not close the MongoDB client.");
      process.exitCode = 1;
    });
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
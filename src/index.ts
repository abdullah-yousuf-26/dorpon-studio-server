import { toNodeHandler } from "better-auth/node";
import express, { type ErrorRequestHandler } from "express";
import { adminErrors, adminRouter } from "./admin-router.js";
import { appointmentRouter } from "./appointment-router.js";
import { auth } from "./auth.js";
import { requireAuth, requireRole } from "./auth-guard.js";
import { database, mongoClient } from "./database.js";
import { paymentRouter, stripeWebhook } from "./payment-router.js";
import { profileRouter } from "./profile-router.js";
import { servicesRouter } from "./services-router.js";

const app = express();
const service = "dorpon-studio-api";
const port = Number(process.env.PORT ?? 5000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a whole number from 1 to 65535.");
}

app.disable("x-powered-by");
app.set("trust proxy", "loopback");

const authHandler = toNodeHandler(auth);

app.all("/api/auth/*splat", (request, response) => {
  request.headers["x-dorpon-client-ip"] = request.ip ?? "";
  return authHandler(request, response);
});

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

app.get("/api/account/me", requireAuth, (_request, response) => {
  response.json({ user: response.locals.user });
});

app.get(
  "/api/account/admin",
  requireAuth,
  requireRole("admin"),
  (_request, response) => {
    response.json({ user: response.locals.user });
  },
);

app.get(
  "/api/account/customer",
  requireAuth,
  requireRole("customer"),
  (_request, response) => {
    response.json({ user: response.locals.user });
  },
);

app.post(
  "/api/webhooks/stripe",
  express.raw({ type: "application/json", limit: "256kb", inflate: false }),
  stripeWebhook,
  adminErrors,
);

app.use("/api/payments", requireAuth, paymentRouter, adminErrors);
app.use("/api/services", servicesRouter);
app.use("/api/admin", adminRouter);

const jsonBody = express.json({ limit: "16kb" });

app.use("/api/appointments", requireAuth, jsonBody, appointmentRouter, adminErrors);
app.use("/api/profile", requireAuth, jsonBody, profileRouter, adminErrors);

app.use((_request, response) => {
  response.status(404).json({ error: "Route not found." });
});

const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const errorName = error instanceof Error ? error.name : "UnknownError";
  console.error(`API request failed (${errorName}).`);

  response.status(500).json({ error: "The server could not complete the request." });
};

app.use(handleError);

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

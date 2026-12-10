import express from "express";

const app = express();
const port = Number(process.env.PORT ?? 5000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a whole number from 1 to 65535.");
}

app.disable("x-powered-by");

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok", service: "dorpon-studio-api" });
});

app.use((_request, response) => {
  response.status(404).json({ error: "Route not found." });
});

app.listen(port, (error) => {
  if (error) {
    console.error("Could not start the Dorpon Studio API:", error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`Dorpon Studio API listening on port ${port}.`);
});

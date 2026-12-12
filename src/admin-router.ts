import express, { type ErrorRequestHandler } from "express";
import multer from "multer";
import { adminServices } from "./admin-services.js";
import { adminUsers } from "./admin-users.js";
import { AdminRequestError } from "./admin-utils.js";
import { requireAuth, requireRole } from "./auth-guard.js";
import { adminTransactionList } from "./payment-router.js";

export const adminRouter = express.Router();

adminRouter.use(requireAuth, requireRole("admin"));
adminRouter.use(express.json({ limit: "16kb" }));
adminRouter.use("/services", adminServices);
adminRouter.use("/users", adminUsers);
adminRouter.get("/transactions", adminTransactionList);

export const adminErrors: ErrorRequestHandler = (error, _request, response, next) => {
  if (error instanceof AdminRequestError) {
    response.status(error.status).json({ error: error.message });
    return;
  }

  if (error instanceof multer.MulterError) {
    const oversized = error.code === "LIMIT_FILE_SIZE";

    response.status(oversized ? 413 : 400).json({
      error: oversized
        ? "Choose a photo no larger than 2 MB."
        : "The image form is invalid.",
    });
    return;
  }

  if (error instanceof SyntaxError && "status" in error && error.status === 400) {
    response.status(400).json({ error: "The request body is invalid." });
    return;
  }

  next(error);
};

adminRouter.use(adminErrors);

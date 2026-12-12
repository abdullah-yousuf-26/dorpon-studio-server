import express, { type RequestHandler } from "express";
import type Stripe from "stripe";
import { adminObjectId, adminPage, adminPageSize } from "./admin-utils.js";
import { requireRole } from "./auth-guard.js";
import { checkoutIntegration, startCheckout, stripeClient } from "./checkout.js";
import { ensureTransactionIndexes, recordCheckout, transactions } from "./transactions.js";

export const paymentRouter = express.Router();

paymentRouter.post("/:id/checkout", requireRole("customer"), async (request, response) => {
  response.set("Cache-Control", "no-store");

  const url = await startCheckout(
    adminObjectId(request.params.id),
    adminObjectId(response.locals.user.id),
  );

  response.json({ url });
});

export const stripeWebhook: RequestHandler = async (request, response) => {
  const signature = request.get("stripe-signature");

  if (!signature || !Buffer.isBuffer(request.body)) {
    response.status(400).json({ error: "Missing Stripe signature or request body." });
    return;
  }

  const stripe = stripeClient();
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      request.body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!.trim(),
    );
  } catch {
    response.status(400).json({ error: "Invalid Stripe signature." });
    return;
  }

  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.expired") {
    response.status(204).end();
    return;
  }

  const isCompleted = event.type === "checkout.session.completed";
  const checkout = event.data.object;
  const metadata = checkout.metadata;

  if (
    event.livemode ||
    checkout.mode !== "payment" ||
    metadata?.integration !== checkoutIntegration ||
    (isCompleted && checkout.payment_status !== "paid") ||
    (!isCompleted && checkout.payment_status !== "unpaid")
  ) {
    response.status(204).end();
    return;
  }

  const { appointmentId, customerId, attemptKey } = metadata;

  if (!attemptKey || checkout.client_reference_id !== appointmentId) {
    response.status(400).json({ error: "Missing appointment reference." });
    return;
  }

  await recordCheckout(
    checkout,
    { appointmentId: adminObjectId(appointmentId), customerId: adminObjectId(customerId), attemptKey },
    isCompleted ? "paid" : "failed",
    new Date(event.created * 1000),
  );

  response.status(204).end();
};

export const adminTransactionList: RequestHandler = async (request, response) => {
  response.set("Cache-Control", "no-store");
  await ensureTransactionIndexes();

  const paging = adminPage(request.query.page, await transactions.estimatedDocumentCount());
  const rows = await transactions.find()
    .sort({ createdAt: -1, _id: -1 })
    .skip((paging.page - 1) * adminPageSize)
    .limit(adminPageSize)
    .toArray();

  response.json({
    ...paging,
    items: rows.map((row) => ({
      id: row._id.toHexString(),
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      serviceName: row.serviceName,
      appointmentDate: row.appointmentDate,
      amount: row.amount,
      currency: row.currency,
      reference: row.stripeSessionId.slice(-12),
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    })),
  });
};

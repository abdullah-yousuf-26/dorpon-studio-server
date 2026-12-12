import type { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { appointments } from "./appointments.js";
import { checkoutCurrency } from "./checkout.js";
import { database, mongoClient } from "./database.js";

type Transaction = {
  appointmentId: ObjectId;
  customerId: ObjectId;
  customerName: string;
  customerEmail: string;
  serviceName: string;
  appointmentDate: string;
  amount: number;
  currency: string;
  stripeSessionId: string;
  status: "paid" | "failed";
  createdAt: Date;
};

export const transactions = database.collection<Transaction>("transactions");

let indexSetup: Promise<string[]> | undefined;

export function ensureTransactionIndexes() {
  indexSetup ??= transactions.createIndexes([
    { key: { stripeSessionId: 1 }, unique: true, name: "checkout_session_unique" },
    { key: { createdAt: -1, _id: -1 }, name: "transaction_history" },
  ]).catch((error) => {
    indexSetup = undefined;
    throw error;
  });

  return indexSetup;
}

export async function recordCheckout(
  checkout: Stripe.Checkout.Session,
  identity: { appointmentId: ObjectId; customerId: ObjectId; attemptKey: string },
  status: Transaction["status"],
  createdAt: Date,
) {
  await ensureTransactionIndexes();

  await mongoClient.withSession((session) => session.withTransaction(async () => {
    if (await transactions.findOne({ stripeSessionId: checkout.id }, { session })) return;

    const filter = {
      _id: identity.appointmentId,
      customerId: identity.customerId,
      "checkout.key": identity.attemptKey,
      paymentStatus: "unpaid" as const,
    };
    const appointment = await appointments.findOne(filter, { session });
    const amount = checkout.amount_total;

    if (
      !appointment ||
      (status === "paid" && appointment.status !== "confirmed") ||
      (appointment.checkout?.sessionId && appointment.checkout.sessionId !== checkout.id) ||
      amount === null ||
      amount !== Math.round(appointment.servicePrice * 100) ||
      checkout.currency !== checkoutCurrency
    ) {
      throw new Error("Stripe Checkout did not match the reserved appointment.");
    }

    await appointments.updateOne(
      filter,
      status === "paid"
        ? { $set: { paymentStatus: "paid" }, $unset: { checkout: "" } }
        : { $unset: { checkout: "" } },
      { session },
    );

    await transactions.insertOne({
      appointmentId: appointment._id,
      customerId: appointment.customerId,
      customerName: appointment.customerName,
      customerEmail: appointment.customerEmail,
      serviceName: appointment.serviceName,
      appointmentDate: appointment.appointmentDate,
      amount,
      currency: checkoutCurrency,
      stripeSessionId: checkout.id,
      status,
      createdAt,
    }, { session });
  }, { timeoutMS: 10_000 }));
}

import { randomUUID } from "node:crypto";
import type { ObjectId } from "mongodb";
import Stripe from "stripe";
import { AdminRequestError } from "./admin-utils.js";
import { appointments } from "./appointments.js";

export const checkoutIntegration = "dorpon-studio";
export const checkoutCurrency = "bdt";

let stripe: Stripe | undefined;

export function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();

  if (!key?.startsWith("sk_test_") || !process.env.STRIPE_WEBHOOK_SECRET?.trim().startsWith("whsec_")) {
    throw new AdminRequestError(503, "Stripe test payments are unavailable.");
  }

  stripe ??= new Stripe(key, { timeout: 6_000, maxNetworkRetries: 1 });
  return stripe;
}

export async function startCheckout(appointmentId: ObjectId, customerId: ObjectId) {
  const owned = { _id: appointmentId, customerId };
  const eligible = { ...owned, status: "confirmed" as const, paymentStatus: "unpaid" as const };
  const appointment = await appointments.findOne(owned);

  if (!appointment) throw new AdminRequestError(404, "Appointment not found.");
  if (appointment.status !== "confirmed" || appointment.paymentStatus !== "unpaid") {
    throw new AdminRequestError(409, "Only confirmed and unpaid appointments can be paid.");
  }

  const amount = Math.round(appointment.servicePrice * 100);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 99_999_999) {
    throw new AdminRequestError(422, "This appointment price is outside the checkout range.");
  }

  const client = stripeClient();
  const origin = new URL(process.env.BETTER_AUTH_URL!).origin;
  const id = appointmentId.toHexString();
  const returnPath = origin + "/dashboard/customer/payments/";
  const returnQuery = "?appointment=" + id;

  const reserved = await appointments.findOneAndUpdate(
    { ...eligible, checkout: { $exists: false } },
    { $set: { checkout: { key: randomUUID(), startedAt: new Date() } } },
    { returnDocument: "after" },
  );
  const current = reserved ?? await appointments.findOne(eligible);
  const attempt = current?.checkout;

  if (!attempt) {
    throw new AdminRequestError(409, "The appointment changed. Refresh My appointments.");
  }

  let session: Stripe.Checkout.Session;

  try {
    if (attempt.sessionId) {
      session = await client.checkout.sessions.retrieve(attempt.sessionId);
    } else {
      // Reuse the same key within Stripe's idempotency retention window.
      if (Date.now() - attempt.startedAt.getTime() >= 23 * 60 * 60 * 1000) {
        throw new AdminRequestError(409, "An earlier checkout is still being verified. Contact the studio.");
      }

      session = await client.checkout.sessions.create({
        mode: "payment",
        allowed_payment_method_types: ["card"],
        adaptive_pricing: { enabled: false },
        client_reference_id: id,
        customer_email: appointment.customerEmail,
        success_url: returnPath + "success" + returnQuery,
        cancel_url: returnPath + "cancel" + returnQuery,
        metadata: {
          integration: checkoutIntegration,
          appointmentId: id,
          customerId: customerId.toHexString(),
          attemptKey: attempt.key,
        },
        line_items: [{
          quantity: 1,
          price_data: {
            currency: checkoutCurrency,
            unit_amount: amount,
            product_data: { name: appointment.serviceName },
          },
        }],
      }, { idempotencyKey: attempt.key });

      await appointments.updateOne(
        { ...eligible, "checkout.key": attempt.key },
        { $set: { "checkout.sessionId": session.id } },
      );
    }
  } catch (error) {
    if (
      error instanceof Stripe.errors.StripeInvalidRequestError &&
      error.statusCode === 400 &&
      !attempt.sessionId
    ) {
      // Stripe rejected these parameters before opening a session.
      await appointments.updateOne(
        { ...eligible, "checkout.key": attempt.key, "checkout.sessionId": { $exists: false } },
        { $unset: { checkout: "" } },
      );
      throw new AdminRequestError(422, "Stripe could not accept this price or checkout configuration.");
    }

    if (error instanceof Stripe.errors.StripeError) {
      throw new AdminRequestError(503, "Stripe could not open checkout. Please try again.");
    }

    throw error;
  }

  if (session.status !== "open" || !session.url) {
    throw new AdminRequestError(409, "Checkout is being verified. Refresh My appointments shortly.");
  }

  return session.url;
}

export async function expireCheckout(sessionId: string) {
  const { checkout } = stripeClient();
  const session = await checkout.sessions.retrieve(sessionId);

  if (session.status === "expired") return true;
  if (session.status !== "open") return false;

  try {
    return (await checkout.sessions.expire(sessionId)).status === "expired";
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;

    // Payment or another cancellation may have completed while Stripe received this request.
    return (await checkout.sessions.retrieve(sessionId)).status === "expired";
  }
}

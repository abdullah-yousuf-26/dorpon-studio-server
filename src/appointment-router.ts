import express from "express";
import { MongoServerError, ObjectId } from "mongodb";
import {
  AdminRequestError,
  adminObjectId,
  adminPage,
  adminPageSize,
} from "./admin-utils.js";
import {
  activeStatuses,
  appointments,
  appointmentView,
  ensureAppointmentIndexes,
  slotStart,
  timeSlots,
  validBookingDate,
  type AppointmentStatus,
} from "./appointments.js";
import { requireRole } from "./auth-guard.js";
import { expireCheckout } from "./checkout.js";
import { database } from "./database.js";
import { services } from "./services.js";

export const appointmentRouter = express.Router();

type SignedInUser = {
  id: string;
  name: string;
  email: string;
  role: "customer" | "admin";
};

function appointmentScope(user: SignedInUser) {
  return user.role === "admin" ? {} : { customerId: adminObjectId(user.id) };
}

appointmentRouter.get("/slots", requireRole("customer"), async (request, response) => {
  const date = request.query.date;

  if (!validBookingDate(date)) {
    throw new AdminRequestError(400, "Choose a valid appointment date.");
  }

  const reserved = await appointments.distinct("timeSlot", {
    appointmentDate: date,
    status: { $in: activeStatuses },
  });

  const taken = new Set(reserved);
  const now = Date.now();

  response.json({
    date,
    slots: timeSlots.filter((time) => slotStart(date, time) > now && !taken.has(time)),
  });
});

appointmentRouter.get("/summary", async (_request, response) => {
  const user = response.locals.user as SignedInUser;

  const rows = await appointments.aggregate<{ _id: AppointmentStatus; count: number }>([
    { $match: appointmentScope(user) },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]).toArray();

  const counts = { pending: 0, confirmed: 0, cancelled: 0 };
  for (const row of rows) counts[row._id] = row.count;

  const total = counts.pending + counts.confirmed + counts.cancelled;

  if (user.role === "customer") {
    response.json({ total, ...counts });
    return;
  }

  const [customers, activeServices, paid] = await Promise.all([
    database.collection("users").countDocuments({ role: "customer" }),
    services.countDocuments({ status: "active" }),
    appointments.countDocuments({ paymentStatus: "paid" }),
  ]);

  response.json({ total, ...counts, customers, activeServices, paid });
});

appointmentRouter.get("/", async (request, response) => {
  const filter = appointmentScope(response.locals.user as SignedInUser);
  const paging = adminPage(request.query.page, await appointments.countDocuments(filter));

  const rows = await appointments
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((paging.page - 1) * adminPageSize)
    .limit(adminPageSize)
    .toArray();

  response.json({ items: rows.map(appointmentView), ...paging });
});

appointmentRouter.get("/:id", async (request, response) => {
  const filter = {
    _id: adminObjectId(request.params.id),
    ...appointmentScope(response.locals.user as SignedInUser),
  };

  const appointment = await appointments.findOne(filter);

  if (!appointment) throw new AdminRequestError(404, "Appointment not found.");

  response.json({ appointment: appointmentView(appointment) });
});

appointmentRouter.post("/", requireRole("customer"), async (request, response) => {
  const user = response.locals.user as SignedInUser;
  const { serviceId, appointmentDate, timeSlot, message } = request.body ?? {};

  if (!validBookingDate(appointmentDate)) {
    throw new AdminRequestError(400, "Choose a valid appointment date.");
  }

  if (
    typeof timeSlot !== "string" ||
    !timeSlots.includes(timeSlot) ||
    slotStart(appointmentDate, timeSlot) <= Date.now()
  ) {
    throw new AdminRequestError(400, "Choose a future time slot.");
  }

  if (message !== undefined && (typeof message !== "string" || message.trim().length > 500)) {
    throw new AdminRequestError(400, "Keep the message within 500 characters.");
  }

  const service = await services.findOne({
    _id: adminObjectId(serviceId),
    status: "active",
    deletedAt: { $exists: false },
  });

  if (!service) throw new AdminRequestError(404, "This service is no longer available.");

  await ensureAppointmentIndexes();

  const appointment = {
    _id: new ObjectId(),
    serviceId: service._id,
    customerId: adminObjectId(user.id),
    serviceName: service.serviceName,
    serviceCategory: service.category,
    serviceImage: service.image,
    servicePrice: service.price,
    customerName: user.name,
    customerEmail: user.email,
    appointmentDate,
    timeSlot,
    message: typeof message === "string" ? message.trim() : "",
    status: "pending" as const,
    paymentStatus: "unpaid" as const,
    createdAt: new Date(),
  };

  try {
    await appointments.insertOne(appointment);
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new AdminRequestError(409, "This time slot is already taken. Choose another time.");
    }

    throw error;
  }

  response.status(201).json({ appointment: appointmentView(appointment) });
});

appointmentRouter.patch("/:id/status", async (request, response) => {
  const user = response.locals.user as SignedInUser;
  const status = request.body?.status;

  if (status !== "cancelled" && (status !== "confirmed" || user.role !== "admin")) {
    throw new AdminRequestError(400, "That appointment change is not allowed.");
  }

  const id = adminObjectId(request.params.id);
  const filter = { _id: id, ...appointmentScope(user) };
  const allowed: AppointmentStatus[] =
    status === "cancelled" && user.role === "admin" ? activeStatuses : ["pending"];

  let updated = await appointments.findOneAndUpdate(
    { ...filter, status: { $in: allowed }, checkout: { $exists: false } },
    { $set: { status } },
    { returnDocument: "after" },
  );

  if (!updated && status === "cancelled" && user.role === "admin") {
    const current = await appointments.findOne({ ...filter, status: "confirmed" });
    const checkout = current?.checkout;

    if (checkout?.sessionId && await expireCheckout(checkout.sessionId)) {
      updated = await appointments.findOneAndUpdate(
        {
          ...filter,
          status: "confirmed",
          $or: [{ checkout: { $exists: false } }, { "checkout.key": checkout.key }],
        },
        { $set: { status } },
        { returnDocument: "after" },
      );
    }
  }

  if (!updated) {
    if (!(await appointments.findOne(filter, { projection: { _id: 1 } }))) {
      throw new AdminRequestError(404, "Appointment not found.");
    }

    throw new AdminRequestError(409, "The appointment status has changed. Refresh and try again.");
  }

  response.json({ appointment: appointmentView(updated) });
});

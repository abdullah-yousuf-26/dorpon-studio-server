import type { ObjectId } from "mongodb";
import { database, mongoClient } from "./database.js";

export type AppointmentStatus = "pending" | "confirmed" | "cancelled";

export type AppointmentDocument = {
  _id: ObjectId;
  serviceId: ObjectId;
  customerId: ObjectId;
  serviceName: string;
  serviceCategory: string;
  serviceImage: string;
  servicePrice: number;
  customerName: string;
  customerEmail: string;
  appointmentDate: string;
  timeSlot: string;
  message: string;
  status: AppointmentStatus;
  paymentStatus: "unpaid" | "paid";
  checkout?: { key: string; startedAt: Date; sessionId?: string };
  createdAt: Date;
};

export const appointments = database.collection<AppointmentDocument>("appointments");
export const activeStatuses: AppointmentStatus[] = ["pending", "confirmed"];

export const timeSlots = [
  "10:00", "11:00", "12:00", "14:00",
  "15:00", "16:00", "17:00", "18:00",
];

let indexSetup: Promise<string[]> | undefined;

export function ensureAppointmentIndexes() {
  indexSetup ??= mongoClient.connect()
    .then(() => appointments.createIndexes([
      {
        key: { appointmentDate: 1, timeSlot: 1 },
        name: "one_active_booking_per_slot",
        unique: true,
        partialFilterExpression: { status: { $in: activeStatuses } },
      },
      {
        key: { customerId: 1, createdAt: -1, _id: -1 },
        name: "customer_appointment_history",
      },
      {
        key: { createdAt: -1, _id: -1 },
        name: "appointment_history",
      },
    ]))
    .catch((error) => {
      indexSetup = undefined;
      throw error;
    });

  return indexSetup;
}

export function validBookingDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(value + "T00:00:00.000Z");

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

export function slotStart(date: string, time: string) {
  return new Date(date + "T" + time + ":00+06:00").getTime();
}

export function appointmentView(appointment: AppointmentDocument) {
  return {
    id: appointment._id.toHexString(),
    serviceId: appointment.serviceId.toHexString(),
    customerId: appointment.customerId.toHexString(),
    serviceName: appointment.serviceName,
    serviceCategory: appointment.serviceCategory,
    serviceImage: appointment.serviceImage,
    servicePrice: appointment.servicePrice,
    customerName: appointment.customerName,
    customerEmail: appointment.customerEmail,
    appointmentDate: appointment.appointmentDate,
    timeSlot: appointment.timeSlot,
    message: appointment.message,
    status: appointment.status,
    paymentStatus: appointment.paymentStatus,
    createdAt: appointment.createdAt.toISOString(),
  };
}

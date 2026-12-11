import type { ObjectId } from "mongodb";
import { database } from "./database.js";

export type ServiceDocument = {
  _id: ObjectId;
  serviceName: string;
  category: string;
  description: string;
  price: number;
  duration: number;
  image: string;
  status: "active" | "inactive";
  createdAt: Date;
  deletedAt?: Date;
};

export const services = database.collection<ServiceDocument>("services");

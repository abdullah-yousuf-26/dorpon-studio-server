import { ObjectId } from "mongodb";

export class AdminRequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "AdminRequestError";
  }
}

export function adminObjectId(value: unknown) {
  if (typeof value !== "string" || !/^[a-f0-9]{24}$/i.test(value)) {
    throw new AdminRequestError(404, "Record not found.");
  }

  return new ObjectId(value);
}

export const adminPageSize = 12;

export function adminPage(value: unknown, total: number) {
  const requested =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  const totalPages = Math.max(1, Math.ceil(total / adminPageSize));
  const page = Number.isSafeInteger(requested)
    ? Math.min(totalPages, Math.max(1, requested))
    : 1;

  return { page, totalPages, total };
}

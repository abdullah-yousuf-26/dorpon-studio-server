import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";
import { auth } from "./auth.js";

type Role = "customer" | "admin";

export const requireAuth: RequestHandler = async (request, response, next) => {
  response.set("Cache-Control", "no-store");

  const token = /^Bearer (\S+)$/i.exec(request.get("Authorization") ?? "")?.[1];

  if (!token) {
    response.status(401).json({ error: "Sign in to continue." });
    return;
  }

  const { payload } = await auth.api.verifyJWT({ body: { token } });

  if (!payload?.sub || typeof payload.sid !== "string") {
    response.status(401).json({ error: "Invalid or expired access token." });
    return;
  }

  const current = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true, disableRefresh: true },
  });

  if (
    !current ||
    current.user.id !== payload.sub ||
    current.session.id !== payload.sid
  ) {
    response.status(401).json({ error: "Your session has ended. Sign in again." });
    return;
  }

  const { id, name, email, role, isBlocked } = current.user;

  if (isBlocked || (role !== "customer" && role !== "admin")) {
    response.status(403).json({ error: "This account cannot access the dashboard." });
    return;
  }

  response.locals.user = { id, name, email, role };
  next();
};

export function requireRole(role: Role): RequestHandler {
  return (_request, response, next) => {
    if (response.locals.user?.role !== role) {
      response.status(403).json({ error: "You do not have access to this area." });
      return;
    }

    next();
  };
}

import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { database, mongoClient } from "./database.js";

function requireEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the server environment.`);
  return value;
}

const authOrigin = new URL(requireEnv("BETTER_AUTH_URL")).origin;
const secret = requireEnv("BETTER_AUTH_SECRET");

if (secret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters.");
}

function isHttpsImage(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return false;

  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const auth = betterAuth({
  appName: "Dorpon Studio",
  baseURL: authOrigin,
  secret,
  trustedOrigins: [authOrigin],
  database: mongodbAdapter(database, { client: mongoClient }),
  user: {
    modelName: "users",
    additionalFields: {
      role: {
        type: ["customer", "admin"],
        defaultValue: "customer",
        input: false,
        required: true,
      },
      isBlocked: {
        type: "boolean",
        defaultValue: false,
        input: false,
        required: true,
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
  },
  account: {
    accountLinking: { enabled: false },
    encryptOAuthTokens: true,
  },
  socialProviders: {
    google: {
      clientId: requireEnv("GOOGLE_CLIENT_ID"),
      clientSecret: requireEnv("GOOGLE_CLIENT_SECRET"),
    },
  },
  rateLimit: { enabled: true, storage: "database" },
  advanced: {
    cookiePrefix: "dorpon-studio",
    ipAddress: { ipAddressHeaders: ["x-dorpon-client-ip"] },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const isRegistration = ctx.path === "/sign-up/email";
      const isPasswordChange = [
        "/change-password",
        "/reset-password",
        "/set-password",
      ].includes(ctx.path);

      if (isRegistration || isPasswordChange) {
        const password = isRegistration
          ? ctx.body?.password
          : ctx.body?.newPassword;

        if (
          typeof password !== "string" ||
          password.length < 6 ||
          password.length > 128 ||
          !/[A-Z]/.test(password) ||
          !/[a-z]/.test(password)
        ) {
          throw new APIError("BAD_REQUEST", {
            message: "Use 6–128 characters with an uppercase and a lowercase letter.",
          });
        }
      }

      if (isRegistration && !isHttpsImage(ctx.body?.image)) {
        throw new APIError("BAD_REQUEST", {
          message: "Enter an HTTPS link for your profile image.",
        });
      }
    }),
  },
  plugins: [
    jwt({
      disableSettingJwtHeader: true,
      jwt: {
        issuer: authOrigin,
        audience: "dorpon-studio-api",
        expirationTime: "5m",
        definePayload: ({ session }) => ({ sid: session.id }),
      },
    }),
  ],
});

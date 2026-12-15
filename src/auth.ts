import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
} from "better-auth/api";
import { jwt } from "better-auth/plugins";

import {
  database,
  mongoClient,
} from "./database.js";

import {
  uploadRegistrationImage,
} from "./admin-images.js";

import {
  AdminRequestError,
} from "./admin-utils.js";

function requireEnv(name: string) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(
      `Set ${name} in the server environment.`
    );
  }

  return value;
}

const authOrigin = new URL(
  requireEnv("BETTER_AUTH_URL")
).origin;

const secret = requireEnv("BETTER_AUTH_SECRET");

if (secret.length < 32) {
  throw new Error(
    "BETTER_AUTH_SECRET must contain at least 32 characters."
  );
}

/* Retain compatibility with existing HTTPS images */

function isHttpsImage(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 2048
  ) {
    return false;
  }

  try {
    const url = new URL(value);

    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

/* Additional single-instance upload protection */

let uploadWindowStart = Date.now();
let uploadAttempts = 0;
let uploadsInProgress = 0;

async function processRegistrationPhoto(
  value: string
) {
  if (
    Date.now() - uploadWindowStart >= 60 * 60 * 1000
  ) {
    uploadWindowStart = Date.now();
    uploadAttempts = 0;
  }

  if (
    uploadAttempts >= 60 ||
    uploadsInProgress >= 3
  ) {
    throw new APIError("TOO_MANY_REQUESTS", {
      message:
        "Image uploads are busy. Please try again later.",
    });
  }

  uploadAttempts++;
  uploadsInProgress++;

  try {
    return await uploadRegistrationImage(value);
  } catch (error) {
    if (
      error instanceof AdminRequestError &&
      error.status === 400
    ) {
      throw new APIError("BAD_REQUEST", {
        message: error.message,
      });
    }

    throw new APIError("INTERNAL_SERVER_ERROR", {
      message:
        "Could not upload your profile photo. Please try again.",
    });
  } finally {
    uploadsInProgress--;
  }
}

export const auth = betterAuth({
  appName: "Dorpon Studio",

  baseURL: authOrigin,

  secret,

  trustedOrigins: [authOrigin],

  database: mongodbAdapter(database, {
    client: mongoClient,
  }),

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
    accountLinking: {
      enabled: false,
    },
    encryptOAuthTokens: true,
  },

  socialProviders: {
    google: {
      clientId: requireEnv("GOOGLE_CLIENT_ID"),
      clientSecret: requireEnv(
        "GOOGLE_CLIENT_SECRET"
      ),
    },
  },

  rateLimit: {
    enabled: true,
    storage: "database",

    customRules: {
      "/sign-up/email": {
        window: 60,
        max: 5,
      },
    },
  },

  advanced: {
    cookiePrefix: "dorpon-studio",

    ipAddress: {
      ipAddressHeaders: [
        "x-dorpon-client-ip",
      ],
    },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const isRegistration =
        ctx.path === "/sign-up/email";

      const isPasswordChange = [
        "/change-password",
        "/reset-password",
        "/set-password",
      ].includes(ctx.path);

      /* Existing password validation */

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
            message:
              "Use 6–128 characters with an uppercase and a lowercase letter.",
          });
        }
      }

      /* Direct image upload during registration */

      if (isRegistration) {
        const image = ctx.body?.image;

        if (
          typeof image === "string" &&
          image.startsWith("data:image/")
        ) {
          const name = ctx.body?.name;
          const email = ctx.body?.email;

          if (
            typeof name !== "string" ||
            !name.trim() ||
            name.trim().length > 100 ||
            typeof email !== "string" ||
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
          ) {
            throw new APIError("BAD_REQUEST", {
              message:
                "Enter a valid name and email address.",
            });
          }

          const hostedImage =
            await processRegistrationPhoto(image);

          return {
            context: {
              ...ctx,
              body: {
                ...ctx.body,
                image: hostedImage,
              },
            },
          };
        }

        if (!isHttpsImage(image)) {
          throw new APIError("BAD_REQUEST", {
            message:
              "Please select a valid profile photo.",
          });
        }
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

        definePayload: ({ session }) => ({
          sid: session.id,
        }),
      },
    }),
  ],
});

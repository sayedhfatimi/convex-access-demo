/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as audit from "../audit.js";
import type * as auth from "../auth.js";
import type * as cards from "../cards.js";
import type * as constants from "../constants.js";
import type * as crons from "../crons.js";
import type * as errors from "../errors.js";
import type * as grants from "../grants.js";
import type * as guard from "../guard.js";
import type * as invitations from "../invitations.js";
import type * as limits from "../limits.js";
import type * as members from "../members.js";
import type * as names from "../names.js";
import type * as retention from "../retention.js";
import type * as users from "../users.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  audit: typeof audit;
  auth: typeof auth;
  cards: typeof cards;
  constants: typeof constants;
  crons: typeof crons;
  errors: typeof errors;
  grants: typeof grants;
  guard: typeof guard;
  invitations: typeof invitations;
  limits: typeof limits;
  members: typeof members;
  names: typeof names;
  retention: typeof retention;
  users: typeof users;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  access: import("@sayedhfatimi/convex-access/_generated/component.js").ComponentApi<"access">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};

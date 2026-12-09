import { RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  signUpBurst: {
    kind: "token bucket",
    rate: 1,
    period: 3 * SECOND,
    capacity: 10,
  },
  signUpDaily: { kind: "fixed window", rate: 1000, period: DAY, start: 0 },
  writes: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 15 },
  workspacesDaily: { kind: "fixed window", rate: 500, period: DAY, start: 0 },
});

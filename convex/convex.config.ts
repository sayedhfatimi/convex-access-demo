import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import auth from "@convex-dev/auth/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import access from "@sayedhfatimi/convex-access/convex.config.js";
import { defineApp } from "convex/server";

const app = defineApp();
app.use(auth);
app.use(authUsername);
app.use(authPassword);
app.use(access);
app.use(rateLimiter);

export default app;

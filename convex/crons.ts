import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "erase demo people older than 24 hours",
  { minutes: 5 },
  internal.retention.run,
  {},
);

crons.interval(
  "purge demo audit entries older than 24 hours",
  { minutes: 5 },
  internal.retention.purge,
  {},
);

export default crons;

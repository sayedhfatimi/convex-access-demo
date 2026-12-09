import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.hourly(
  "erase demo people older than 24 hours",
  { minuteUTC: 0 },
  internal.retention.run,
  {},
);

export default crons;
